# Gridpop

A block-placement puzzle for the browser: drop blocks onto an 8×8 grid and fill rows or columns to clear them. Play solo, or 1v1 a friend online with the same blocks and a 3-minute timer.

**Play:** https://gridpop-five.vercel.app

## Files

- `index.html`: page layout
- `style.css`: look and animations
- `game.js`: the game (pieces, placing, clearing, scoring, drag and drop, keyboard, sound, saving)
- `versus.js`: online 1v1 over PeerJS (WebRTC); no server of its own

No build step: open `index.html` in a browser to play locally.

## Deploying

Vercel deploys automatically: every push to `main` goes live at the link above.
