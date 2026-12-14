# Gridpop

A block-placement puzzle for the browser: drop blocks onto an 8×8 grid and fill rows or columns to clear them. Play solo, or 1v1 a friend online with the same blocks: 2:30 rounds, and up to two 30-second overtimes when it is neck and neck.

**Play:** https://gridpop-five.vercel.app

## Files

- `index.html`: page layout
- `style.css`: look and animations
- `engine.js`: the rules and the piece generator, shared by the game, the 1v1 replay check and the simulation
- `game.js`: the game screen (drag and drop, keyboard, sound, saving)
- `versus.js`: online 1v1 over PeerJS (WebRTC); no server of its own. Players send moves, each side replays the other's moves to score them, and the block seed is made from both players' secrets
- `og.png`: the link-preview image shown when the game or an invite link is shared; its source is `tools/og/og.html`
- `tools/simulate.js`: piece-generator balance simulation (`node tools/simulate.js 2000`); not deployed
- `tools/simulate-opening.js`: game length and scores over time, solo and 1v1, per skill level, and the gentler opening (`node tools/simulate-opening.js 1000`); not deployed
- `tools/simulate-skill.js`: does the better player win? Bots of six skill levels play 1v1 rounds under the real rules (`node tools/simulate-skill.js 3000`); not deployed
- `tools/simulate-rounds.js`: round length and overtime simulation, bots racing the clock (`node tools/simulate-rounds.js 500`); not deployed
- `tools/e2e/`: end-to-end test of solo play and online 1v1, including cheating attempts; not deployed

No build step: open `index.html` in a browser to play locally.

## Testing

Needs Node and Edge or Chrome (found automatically). The test opens two copies of the game in a headless browser and plays real 1v1 matches between them over the PeerJS cloud: solo play, joining, identical blocks, live scores, rematches, leaving, one side sending a fake score, an illegal move, a late move, a swapped seed or no seed at all, and a lag spike at the buzzer.

```
node tools/e2e/run.js                                         # the files in this folder
node tools/e2e/run.js --live=https://gridpop-five.vercel.app  # what is deployed
node tools/e2e/run.js --browser="C:/path/to/chrome.exe"       # pick the browser (or set BROWSER)
```

It prints one PASS or FAIL line per check and exits 0 only when every check passes. A run takes about 20 to 40 seconds; it needs the internet, because matchmaking goes through the free PeerJS server.

## Deploying

Vercel deploys automatically: every push to `main` goes live at the link above.

## License

MIT: see `LICENSE`.
