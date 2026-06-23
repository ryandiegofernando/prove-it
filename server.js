const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*" }
});

app.use(express.static(path.join(__dirname)));

const gameData = {
    genres: {
        "Sports": ["Athletes with jerseys #10", "Professional Basketball Teams", "Olympic Host Cities", "World Cup Winning Countries", "Tennis Players"],
        "Food and Drink": ["Sodas / Soft Drinks", "Fast Food Chains", "Types of Fruit", "Pizza Toppings", "Ice Cream Flavors"],
        "Geography": ["Asian Countries", "US State Capitals", "Countries and Capitals of Europe", "Major World Rivers", "Island Nations"],
        "History": ["Roman Emperors", "US Presidents", "Ancient Civilizations", "Famous Explorers", "Wonders of the Ancient World"],
        "Sciences": ["Periodic Table Elements", "Human Body Organs", "Constellations", "Types of Clouds", "Types of Dinosaurs"],
        "Cinema": ["Marvel Cinematic Universe Movies", "Oscar-Winning Actors", "Disney Animated Classics", "Movie Directors", "Sci-Fi Franchises"],
        "Music": ["Rock Bands", "Instruments in an Orchestra", "Pop Singers with Grammys", "Famous Rappers", "Musical Instruments"],
        "Pop Culture": ["Social Media Platforms", "Video Game Franchises", "Superhero Names with Capes", "Clothing Brands", "Anime Series"]
    },
    equivalence: {
        "diet coke": "diet cococola",
        "diet coca cola": "diet cococola",
        "coke": "coca cola"
    }
};

const rooms = {};

function generateRoomCode() {
    return Math.random().toString(36).substring(2, 6).toUpperCase();
}

io.on('connection', (socket) => {
    let currentRoom = null;
    let playerNickname = "";

    socket.on('createRoom', ({ nickname, isPublic }) => {
        const roomCode = generateRoomCode();
        playerNickname = nickname;
        currentRoom = roomCode;

        rooms[roomCode] = {
            code: roomCode,
            isPublic: isPublic,
            players: [{ id: socket.id, name: nickname, score: 0, host: true }],
            gameState: 'lobby',
            maxRounds: 5,
            currentRound: 0,
            currentGenre: "",
            currentTopic: "",
            activeBidderIdx: 0,
            highestBid: 0,
            highestBidderId: null,
            passedPlayers: [],
            kickVotes: {}
        };

        socket.join(roomCode);
        socket.emit('roomCreated', rooms[roomCode]);
        updatePublicRooms();
    });

    socket.on('joinRoom', ({ nickname, code }) => {
        const targetCode = code.toUpperCase();
        if (!rooms[targetCode]) {
            return socket.emit('errorMsg', 'Room not found!');
        }
        const room = rooms[targetCode];
        if (room.gameState !== 'lobby') {
            return socket.emit('errorMsg', 'Game already started!');
        }

        playerNickname = nickname;
        currentRoom = targetCode;
        room.players.push({ id: socket.id, name: nickname, score: 0, host: false });

        socket.join(targetCode);
        io.to(targetCode).emit('roomUpdated', room);
        updatePublicRooms();
    });

    socket.on('getPublicRooms', () => {
        updatePublicRooms();
    });

    function updatePublicRooms() {
        const publicRooms = Object.values(rooms)
            .filter(r => r.isPublic && r.gameState === 'lobby')
            .map(r => ({ code: r.code, count: r.players.length }));
        io.emit('publicRoomsList', publicRooms);
    }

    socket.on('setRounds', (rounds) => {
        if (!currentRoom || !rooms[currentRoom]) return;
        const room = rooms[currentRoom];
        room.maxRounds = parseInt(rounds);
        io.to(currentRoom).emit('roomUpdated', room);
    });

    socket.on('startGame', () => {
        if (!currentRoom || !rooms[currentRoom]) return;
        const room = rooms[currentRoom];
        room.gameState = 'bidding';
        room.currentRound = 1;
        startNewRound(room);
    });

    function startNewRound(room) {
        room.passedPlayers = [];
        room.highestBid = 0;
        room.highestBidderId = null;
        room.activeBidderIdx = 0;

        const genres = Object.keys(gameData.genres);
        room.currentGenre = genres[Math.floor(Math.random() * genres.length)];
        const topics = gameData.genres[room.currentGenre];
        room.currentTopic = topics[Math.floor(Math.random() * topics.length)];

        io.to(room.code).emit('roundStarted', room);
    }

    socket.on('submitInitialEstimate', (bidValue) => {
        const room = rooms[currentRoom];
        if (!room) return;
        const bid = parseInt(bidValue);
        
        if (bid > 40) {
            return socket.emit('errorMsg', 'Initial estimate cannot exceed the realistic limit of 40!');
        }

        room.highestBid = bid;
        room.highestBidderId = socket.id;
        advanceTurn(room);
    });

    socket.on('raiseBid', () => {
        const room = rooms[currentRoom];
        if (!room) return;
        if (room.players[room.activeBidderIdx].id !== socket.id) return;

        room.highestBid += 1;
        room.highestBidderId = socket.id;
        advanceTurn(room);
    });

    socket.on('passBid', () => {
        const room = rooms[currentRoom];
        if (!room) return;
        if (room.players[room.activeBidderIdx].id !== socket.id) return;

        room.passedPlayers.push(socket.id);
        
        const activePlayers = room.players.filter(p => !room.passedPlayers.includes(p.id));
        if (activePlayers.length <= 1) {
            triggerShowdown(room);
        } else {
            advanceTurn(room);
        }
    });

    function advanceTurn(room) {
        do {
            room.activeBidderIdx = (room.activeBidderIdx + 1) % room.players.length;
        } while (room.passedPlayers.includes(room.players[room.activeBidderIdx].id));

        io.to(room.code).emit('biddingUpdated', room);
    }

    function triggerShowdown(room) {
        room.gameState = 'showdown';
        io.to(room.code).emit('showdownStarted', room);
    }

    socket.on('submitShowdownResults', (isSuccess) => {
        const room = rooms[currentRoom];
        if (!room) return;
        
        const bidderId = room.highestBidderId;
        if (isSuccess) {
            room.players.forEach(p => {
                if (p.id === bidderId) p.score += (room.players.length - 1);
            });
        } else {
            room.players.forEach(p => {
                if (p.id !== bidderId) p.score += 1;
            });
        }

        if (room.currentRound >= room.maxRounds) {
            room.gameState = 'ended';
            let highest = -999;
            let winnerName = "";
            room.players.forEach(p => {
                if (p.score > highest) { highest = p.score; winnerName = p.name; }
            });
            io.to(room.code).emit('gameEnded', { room, winnerName });
        } else {
            room.gameState = 'bidding';
            room.currentRound += 1;
            startNewRound(room);
        }
    });

    socket.on('castKickVote', (targetId) => {
        const room = rooms[currentRoom];
        if (!room) return;
        
        if (!room.kickVotes[targetId]) room.kickVotes[targetId] = [];
        if (!room.kickVotes[targetId].includes(socket.id)) {
            room.kickVotes[targetId].push(socket.id);
        }

        const requiredVotes = Math.floor(room.players.length / 2) + 1;
        if (room.kickVotes[targetId].length >= requiredVotes) {
            io.to(room.code).emit('playerKicked', targetId);
            room.players = room.players.filter(p => p.id !== targetId);
            delete room.kickVotes[targetId];
            
            if (room.players.length === 0) {
                delete rooms[currentRoom];
            } else {
                if (room.gameState === 'bidding') advanceTurn(room);
                io.to(room.code).emit('roomUpdated', room);
            }
        } else {
            io.to(room.code).emit('kickVoteStatus', { targetId, currentVotes: room.kickVotes[targetId].length, requiredVotes });
        }
    });

    socket.on('disconnect', () => {
        if (currentRoom && rooms[currentRoom]) {
            const room = rooms[currentRoom];
            room.players = room.players.filter(p => p.id !== socket.id);
            if (room.players.length === 0) {
                delete rooms[currentRoom];
            } else {
                io.to(currentRoom).emit('roomUpdated', room);
            }
            updatePublicRooms();
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
