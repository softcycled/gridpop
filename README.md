# Gridpop

A block-placement puzzle for the browser: drop blocks onto an 8×8 grid and fill rows or columns to clear them. Play solo, or 1v1 a friend online with the same blocks and a 3-minute timer.

**Play:** https://gridpop-five.vercel.app

## Files

- `index.html`: page layout
- `style.css`: look and animations
- `engine.js`: the rules and the piece generator, shared by the game, the 1v1 replay check and the simulation
- `game.js`: the game screen (drag and drop, keyboard, sound, saving)
- `versus.js`: online 1v1 over PeerJS (WebRTC); no server of its own. Players send moves, each side replays the other's moves to score them, and the block seed is made from both players' secrets
- `tools/simulate.js`: piece-generator balance simulation (`node tools/simulate.js 2000`); not deployed

No build step: open `index.html` in a browser to play locally.

## Deploying

Vercel deploys automatically: every push to `main` goes live at the link above.
