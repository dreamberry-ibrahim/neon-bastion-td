# Neon Bastion TD

A complete tower-defense game in a single browser page — pure vanilla JavaScript and canvas, zero libraries, zero external assets. Every sprite is code-drawn vector art and every sound is synthesized live with WebAudio.

**Play online:** https://opengame.io/g/33phj37swh
**Download:** see the [v1.0 release](../../releases) — unzip and open `index.html` in any browser (or serve the folder with any static file server).

## How to play

Defend the core at the end of a serpentine neon track through **20 waves** of six enemy types: fast Darts, swarming Mites, armoured Bulwarks, shielded Aegis units (their shield blocks frost slow until broken) and the JUGGERNAUT boss on waves 10 and 20.

- Pick a tower from the build panel, then click a glowing pad to place it.
- **Blaster** — rapid-fire all-rounder. **Cryo Spire** — slows enemies. **Lance Sniper** — huge range, hunts the toughest target. **Mortar Pod** — splash damage for swarms.
- Four towers, three upgrade levels each, 70% sell-back.
- Earn gold from kill bounties and wave-clear bonuses; cut the 25-second prep timer short by calling the wave early to bank bonus gold.
- Keys 1–4 select a tower, Space calls the wave, F toggles 1×/2× speed, P pauses.

A wave-preview panel names the incoming composition, so every defence is a decision.

## Tech

HTML5 Canvas, vanilla JavaScript, WebAudio API. Zero dependencies.

## Credit

Designed and built with **Muse** (Anthropic's AI coding agent) under human direction for OpenGame Game Jam #1 (Strategy track, entry SUB-6640). Verified by automated playtests: 22/22 functional checks passed with zero page errors; a scripted sensible defence wins with core HP to spare, and no defence at all falls on wave 2 — the balance is real.
