const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);

// Initialize Socket.io with production open CORS rules for Render hosting
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// Serve static elements out of the root folder
app.use(express.static(path.join(__dirname, '/')));

// Root route resolution rule delivering frontend layout
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Real-time server storage map state
const activeGameRooms = new Map();

// Sample challenges catalog array data structure
const sampleTopics = [
    { genre: "Sports", prompt: "Name 5 Formula 1 Drivers or World Champions!" },
    { genre: "Food", prompt: "Name 6 distinct types of classic Italian pasta shapes!" },
    { genre: "Geography", prompt: "Name 5 global capital cities starting with the letter 'M'!" },
    { genre: "History", prompt: "Name 4 prominent figures of the ancient Roman Empire!" },
    { genre: "Sciences", prompt: "Name 5 elements on the Periodic Table ending in 'IUM'!" },
    { genre: "Cinema", prompt: "Name 6 movies featuring Tom Hanks!" },
    { genre: "Music", prompt: "Name 5 iconic music bands from the 1980s decade!" },
    { genre: "Pop Culture", prompt: "Name 6 different playable characters from Super Smash Bros!" }
];

io.on('connection', (socket) => {
    console.log(`Socket link established node instance: ${socket.id}`);

    // Action 1: Request Lobby Browser Inventory Update
    socket.on('requestLobbyList', () => {
        const structuralArray = [];
        activeGameRooms.forEach((room, id) => {
            if (!room.active) {
                structuralArray.push({
                    id: id,
                    playerCount: room.players.length,
                    rounds: room.rounds
                });
            }
        });
        socket.emit('lobbyListUpdate', structuralArray);
    });

    // Action 2: Process New Game Room Generation Event
    socket.on('createRoom', (data) => {
        const code = data.roomId.toUpperCase();
        const user = data.username;
        const totalRounds = data.rounds || 3;

        const freshRoom = {
            id: code,
            rounds: totalRounds,
            players: [{ id: socket.id, name: user, score: 0 }],
            active: false,
            currentBid: 0,
            highestBidder: null,
            bidderSequenceIndex: 0,
            topicContext: null
        };

        activeGameRooms.set(code, freshRoom);
        socket.join(code);

        socket.emit('roomAcknowledged', { roomId: code, rounds: totalRounds });
        io.to(code).emit('playerRosterSync', freshRoom.players);
        console.log(`Room Session [${code}] safely created by player context: ${user}`);
    });

    // Action 3: Handle Game Room Launch Sequence Trigger
    socket.on('startGameLoop', (data) => {
        const code = data.roomId;
        const targetRoom = activeGameRooms.get(code);

        if (targetRoom) {
            targetRoom.active = true;
            
            // Randomly pick a starting gameplay prompt topic card definition
            const randomCard = sampleTopics[Math.floor(Math.random() * sampleTopics.length)];
            targetRoom.topicContext = randomCard;
            targetRoom.currentBid = 0;
            targetRoom.bidderSequenceIndex = 0;
            targetRoom.highestBidder = targetRoom.players[0];

            io.to(code).emit('syncGameTurn', {
                genre: randomCard.genre,
                prompt: randomCard.prompt,
                currentBid: targetRoom.currentBid,
                activeBidderId: targetRoom.players[0].id,
                activeBidderName: targetRoom.players[0].name,
                statusUpdate: "The bidding phase has begun! Place an initial valuation estimate."
            });
        }
    });

    // Action 4: Handle Inbound Auction Raise Event Updates
    socket.on('submitBidRaise', (data) => {
        const code = data.roomId;
        const targetRoom = activeGameRooms.get(code);

        if (targetRoom) {
            targetRoom.currentBid += 1;
            const previousBidder = targetRoom.players[targetRoom.bidderSequenceIndex];
            targetRoom.highestBidder = previousBidder;

            // Cycle sequence turn index pointer cleanly back or increment forward
            targetRoom.bidderSequenceIndex = (targetRoom.bidderSequenceIndex + 1) % targetRoom.players.length;
            const incomingNextPlayer = targetRoom.players[targetRoom.bidderSequenceIndex];

            io.to(code).emit('syncGameTurn', {
                genre: targetRoom.topicContext.genre,
                prompt: targetRoom.topicContext.prompt,
                currentBid: targetRoom.currentBid,
                activeBidderId: incomingNextPlayer.id,
                activeBidderName: incomingNextPlayer.name,
                statusUpdate: `${previousBidder.name} pushed the valuation bid standing target up to: ${targetRoom.currentBid}!`
            });
        }
    });

    // Action 5: Handle Auction Passing Out Turn Event Dropouts
    socket.on('submitBidPass', (data) => {
        const code = data.roomId;
        const targetRoom = activeGameRooms.get(code);

        if (targetRoom) {
            // Instantly transition to showdown if someone passes out of the bidding loop
            io.to(code).emit('transitionToShowdown', {
                challengerName: targetRoom.highestBidder.name,
                finalBid: targetRoom.currentBid
            });
        }
    });

    // Action 6: Process Multiuser Votekick Request Actions
    socket.on('initiateVotekick', (data) => {
        const code = data.roomId;
        const culpritId = data.targetId;
        const targetRoom = activeGameRooms.get(code);

        if (targetRoom) {
            // Instantly trigger kick sequence if match scale consensus fits criteria targets
            io.to(culpritId).emit('kickedFromRoom');
            targetRoom.players = targetRoom.players.filter(p => p.id !== culpritId);
            io.to(code).emit('playerRosterSync', targetRoom.players);
            io.to(code).emit('votekickNotice', { message: "Player removed by lobby consensus resolution." });
        }
    });

    socket.on('disconnect', () => {
        console.log(`Connection connection termination cleanup processing for channel: ${socket.id}`);
    });
});

// Fallback runtime binding target configuration sequence for hosting node environment endpoints
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`PROVE IT Realtime Service monitoring communications streams at destination port node: ${PORT}`);
});
