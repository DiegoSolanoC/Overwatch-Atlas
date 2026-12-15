#!/usr/bin/env node
/**
 * Season 6 YouTube interactions → theater audit batch.
 * Video: https://www.youtube.com/watch?v=ze1Klnkm3c0
 *
 * Elimination chapters (Hudson elims / ally elims) are chatters and are skipped.
 * New interactions become numbered placeholders. Alternate branches land on
 * the existing dialogue (Favorite Animals, Your Awakening, Being in Charge, Mech Slayer).
 *
 *   node scripts/import-season6-youtube-placeholders.mjs
 *   node scripts/import-season6-youtube-placeholders.mjs --write
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
    buildBlankConversationRecord,
    createDialogueLineId,
    createDialoguePathId,
    DEFAULT_DIALOGUE_SCENE,
} from '../src/features/dialogue-theater/data/dialogueTheaterConversationSchema.js';
import { nextConversationNumber } from '../src/features/dialogue-theater/data/dialogueTheaterConversationValidation.js';
import { resolveManifestHeroId } from '../src/features/system-interface/interface-filter-menu/buttons/filterKeyMapping.js';
import { loadManifestHeroIds } from './lib/wiki-quotes-heroes.mjs';
import { scanTheaterAssets } from './import-interaction-folder.mjs';

const require = createRequire(import.meta.url);
const { absFromPublic, FILES } = require('../src/data/registry.cjs');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(__dirname, '..');
const CONVERSATIONS_PATH = absFromPublic(FILES.dialogueTheater.conversations);
const TIMELINE_PATH = absFromPublic(FILES.eventSystem.timelineEvents);
const THEATER_MANIFEST = path.join(REPO, 'src/data/dialogue-theater/theater-assets-manifest.json');
const VOICELINES_DIR = path.join(REPO, 'src/assets/audio/Theater/Voicelines');
const EXTRACT_ROOT = path.join(
    process.env.USERPROFILE || '',
    'OneDrive',
    'Escritorio',
    'ow models',
    'HeroVoice',
);

const dryRun = !process.argv.includes('--write');
const ERA = 'Season 6';

/** Video order, excluding elimination chapters. */
const DIALOGUES = [
    {
        note: 'Hudson & Ashe — bodyguard',
        lines: [
            { folder: 'Hudson', needle: "haven't seen a gentleman like your bodyguard" },
            { folder: 'Ashe', needle: "B.O.B.'s one of a kind" },
            { folder: 'Hudson', needle: 'omnics from all walks of life' },
            { folder: 'Ashe', needle: 'He sure is' },
        ],
    },
    {
        note: 'Hudson & Bastion',
        lines: [
            { folder: 'Hudson', needle: 'longest rap sheets' },
            { folder: 'Bastion', needle: 'wise beeps' },
            { folder: 'Ashe', needle: 'about to get longer' },
        ],
    },
    {
        note: 'Hudson & Brigitte',
        lines: [
            { folder: 'Hudson', needle: 'whole lotta world, nature boy' },
            { folder: 'Hudson', needle: 'regular Socrates' },
            { folder: 'Brigitte', needle: 'release mechanism on your wrist' },
            { folder: 'Hudson', needle: 'Knock yourself out' },
        ],
    },
    {
        note: 'Hudson & D.Mon — worth it',
        lines: [
            { folder: 'Hudson', needle: 'keepin an eye on a place' },
            { folder: 'D.Mon', needle: 'worth it to look out for the people' },
            { folder: 'Hudson', needle: 'darn right about that one' },
        ],
    },
    {
        note: 'Hudson & D.Mon — corner store cats',
        lines: [
            { folder: 'Brigitte', needle: 'cat in every corner store' },
            { folder: 'Hudson', needle: 'Two, if you' },
        ],
    },
    {
        note: 'Hudson & Junker Queen',
        lines: [
            { folder: 'Junker Queen', needle: 'stick their noses in the wrong place' },
            { folder: 'Hudson', needle: 'radioactive wasteland' },
        ],
    },
    {
        note: 'Hudson & Junkrat',
        lines: [
            { folder: 'Junkrat', needle: 'murder in a twisting mansion' },
            { folder: 'Hudson', needle: 'observatory, knife' },
            { folder: 'Junkrat', needle: 'you really are a gumshoe' },
            { folder: 'Hudson', needle: "don't you forget it" },
            { folder: 'Junkrat', needle: 'murder in my favorite film' },
            { folder: 'Hudson', needle: "Never met a case I can't crack" },
            { folder: 'Junkrat', needle: 'the butler did it' },
            { folder: 'Hudson', needle: 'Get outta town' },
        ],
    },
    {
        note: 'Hudson & Juno',
        lines: [
            { folder: 'Juno', needle: 'strange speaking cadence' },
            { folder: 'Hudson', needle: 'Didn\'t pick this up from the pictures' },
            { folder: 'Juno', needle: 'mental dictionary' },
            { folder: 'Hudson', needle: 'fuddy duddy' },
            { folder: 'Hudson', needle: 'bim buggy' },
            { folder: 'Hudson', needle: "What's buzzin" },
            { folder: 'Juno', needle: 'share one of my favorite phrases' },
            { folder: 'Hudson', needle: 'Let \'er rip' },
            { folder: 'Juno', needle: 'Hold your horses' },
            { folder: 'Hudson', needle: "ain't that nifty" },
        ],
    },
    {
        note: 'Hudson & Roadhog',
        lines: [
            { folder: 'Roadhog', needle: 'Watching you, tin man' },
            { folder: 'Hudson', needle: "figure out your identity" },
            { folder: 'Roadhog', needle: "Just don't like you" },
        ],
    },
    {
        note: 'Hudson & Shion',
        lines: [
            { folder: 'Shion', needle: 'come to my next party' },
            { folder: 'Hudson', needle: '12 birthdays a year' },
            { folder: 'Shion', needle: 'birthday police' },
            { folder: 'Shion', needle: 'keep things interesting' },
        ],
    },
    {
        note: 'Hudson & Sojourn',
        lines: [
            { folder: 'Hudson', needle: 'used to make headlines' },
            { folder: 'Sojourn', needle: 'Petras hearings' },
            { folder: 'Hudson', needle: 'nothin newsworthy' },
            { folder: 'Sojourn', needle: 'remembers our good days' },
        ],
    },
    {
        note: 'Hudson & Tracer',
        lines: [
            { folder: 'Tracer', needle: 'Baker Street' },
            { folder: 'Hudson', needle: 'irregular fella' },
            { folder: 'Tracer', needle: 'take the subway' },
            { folder: 'Hudson', needle: 'look out for the rats' },
            { folder: 'Tracer', needle: 'get my steps in' },
        ],
    },
    {
        note: 'Hudson & Venture',
        lines: [
            { folder: 'Venture', needle: 'Venetian cryptograph' },
            { folder: 'Hudson', needle: 'better at solving crimes' },
            { folder: 'Venture', needle: 'seven hundred year old murder' },
            { folder: 'Hudson', needle: 'bust this thing wide open' },
        ],
    },
    {
        note: 'Hudson & Widowmaker',
        lines: [
            { folder: 'Hudson', needle: "Luna's shows" },
            { folder: 'Widowmaker', needle: 'made the world feel' },
            { folder: 'Hudson', needle: 'sweep a crowd off their feet' },
        ],
    },
    {
        note: 'Hudson & Zenyatta',
        lines: [
            { folder: 'Hudson', needle: 'tight-lipped about your old function' },
            { folder: 'Zenyatta', needle: 'burdens of a life never lived' },
            { folder: 'Hudson', needle: 'leave that case cold' },
        ],
    },
    {
        note: 'Hudson, Brigitte & Jetpack Cat',
        lines: [
            { folder: 'Brigitte', needle: 'so many strays' },
            { folder: 'Hudson', needle: 'lonely hearts' },
            { folder: 'Brigitte', needle: 'fuzzy little friend' },
            { folder: 'Jetpack Cat', needle: 'agreeing meows', mode: '03F' },
        ],
    },
    {
        note: 'Sojourn & Ana',
        lines: [
            { folder: 'Sojourn', needle: 'letting Doomfist walk' },
            { folder: 'Ana', needle: "wasn't easy, Vivian" },
            { folder: 'Sojourn', needle: 'burns the whole world down' },
            { folder: 'Ana', needle: 'mercy is only given once' },
        ],
    },
    {
        note: 'Sojourn & D.Mon',
        lines: [
            { folder: 'Sojourn', needle: 'might need a favor' },
            { folder: 'D.Mon', needle: 'Name it, Commander' },
            { folder: 'Sojourn', needle: 'calls me W Duo' },
            { folder: 'D.Mon', needle: 'praise gets much higher' },
        ],
    },
    {
        note: 'Sojourn & D.Va',
        lines: [
            { folder: 'Sojourn', needle: 'stay home with MEKA' },
            { folder: 'D.Va', needle: 'enjoy her spotlight' },
            { folder: 'Sojourn', needle: 'teach me to play one of those fighting games' },
            { folder: 'D.Va', needle: "thought you'd never ask" },
        ],
    },
    {
        note: 'Sojourn & Doctrine',
        lines: [
            { folder: 'Doctrine', needle: 'why my brother forsook me' },
            { folder: 'Sojourn', needle: 'deaths you put on his shoulders' },
            { folder: 'Doctrine', needle: 'unhindered life' },
            { folder: 'Sojourn', needle: 'his illness instead of a person' },
            { folder: 'Doctrine', needle: "Elaine's rudimentary designs" },
            { folder: 'Sojourn', needle: "most notorious criminals" },
        ],
    },
    {
        note: 'Sojourn & Doomfist — still alive',
        lines: [
            { folder: 'Sojourn', needle: "Vendetta didn't kill you" },
            { folder: 'Doomfist', needle: 'do not sound surprised' },
            { folder: 'Sojourn', needle: "hell of a lot more than her" },
        ],
    },
    {
        note: 'Sojourn & Doomfist — crucible',
        lines: [
            { folder: 'Sojourn', needle: 'retake Gr' },
            { folder: 'Doomfist', needle: 'world is a crucible' },
            { folder: 'Sojourn', needle: 'straight answer from you' },
        ],
    },
    {
        note: 'Sojourn & Junker Queen',
        lines: [
            { folder: 'Sojourn', needle: 'any more trouble after Busan' },
            { folder: 'Junker Queen', needle: 'queen of the world' },
            { folder: 'Sojourn', needle: "won't warn you again" },
            { folder: 'Junker Queen', needle: 'spoilsport' },
        ],
    },
    {
        note: 'Sojourn & Junkrat',
        lines: [
            { folder: 'Sojourn', needle: 'micro missiles you stole from MEKA' },
            { folder: 'Junkrat', needle: 'fireworks display' },
            { folder: 'Sojourn', needle: "that's less legal" },
            { folder: 'Junkrat', needle: 'more whimsical' },
        ],
    },
    {
        note: 'Sojourn & Sierra',
        lines: [
            { folder: 'Sierra', needle: 'working with Helix now' },
            { folder: 'Sojourn', needle: 'mutually beneficial' },
            { folder: 'Sierra', needle: "don't sound too sure" },
            { folder: 'Sojourn', needle: 'how Helix operates' },
        ],
    },
    {
        note: 'Sojourn & Sierra — stick around',
        lines: [
            { folder: 'Sojourn', needle: 'hoping for out of Overwatch' },
            { folder: 'Sierra', needle: 'stick around a while longer' },
            { folder: 'Sojourn', needle: 'glad to have you around' },
        ],
    },
    {
        note: 'Sojourn & Tracer',
        lines: [
            { folder: 'Tracer', needle: 'Overwatch is really back' },
            { folder: 'Sojourn', needle: 'I almost can' },
            { folder: 'Winston', needle: 'officially say Overwatch is back' },
        ],
    },
    {
        note: 'Sojourn & Winston',
        lines: [
            { folder: 'Sojourn', needle: 'cleaning up after Talon' },
            { folder: 'Winston', needle: "we'll figure it out" },
            { folder: 'Sojourn', needle: 'We always do' },
        ],
    },
    {
        note: 'Sojourn & Winston — coffee',
        lines: [
            { folder: 'Sojourn', needle: 'old place back up and running' },
            { folder: 'Winston', needle: 'upgrades Efi and Torbjorn' },
            { folder: 'Sojourn', needle: 'fixed the coffee machine' },
        ],
    },
    {
        note: 'Sojourn & Zarya',
        lines: [
            { folder: 'Sojourn', needle: 'gym at all hours' },
            { folder: 'Zarya', needle: 'more training to do' },
            { folder: 'Sojourn', needle: "won't be in any shape to fight" },
            { folder: 'Zarya', needle: 'I am always in shape' },
            { folder: 'Zarya', needle: 'should have been stronger' },
            { folder: 'Sojourn', needle: 'be proud of that' },
            { folder: 'Zarya', needle: "won't fail you this time" },
            { folder: 'Sojourn', needle: 'the team had your back' },
            { folder: 'Zarya', needle: 'draw enemy fire' },
            { folder: 'Sojourn', needle: 'weather the storm together' },
        ],
    },
    {
        note: 'Sojourn, Brigitte & Jetpack Cat',
        lines: [
            { folder: 'Brigitte', needle: 'anything you wanted to say to me, Sojourn' },
            { folder: 'Sojourn', needle: 'the cat was helpful' },
            { folder: 'Brigitte', needle: 'Did you hear that, Fika' },
            { folder: 'Jetpack Cat', needle: 'amused meows', mode: '03F' },
        ],
    },
    {
        note: 'Doomfist & D.Va',
        lines: [
            { folder: 'Doomfist', needle: "Korea's strongest warrior" },
            { folder: 'D.Va', needle: "I'm the best" },
            { folder: 'Doomfist', needle: "hope it's not unfounded" },
        ],
    },
    {
        note: 'Doomfist & Illari',
        lines: [
            { folder: 'Doomfist', needle: 'Searching for your place' },
            { folder: 'Illari', needle: "wouldn't know where to look" },
            { folder: 'Doomfist', needle: 'Embrace your inner conflict' },
        ],
    },
    {
        note: 'Doomfist & Junker Queen',
        lines: [
            { folder: 'Junker Queen', needle: 'killers and madmen' },
            { folder: 'Doomfist', needle: 'welcome the challenge' },
            { folder: 'Junker Queen', needle: 'gonna kill ya someday' },
        ],
    },
    {
        note: 'Doomfist & Mauga',
        lines: [
            { folder: 'Doomfist', needle: 'blind arrogance' },
            { folder: 'Mauga', needle: 'No hard feelings about all that Vendetta' },
            { folder: 'Doomfist', needle: 'Loyalty was never your strength' },
            { folder: 'Mauga', needle: 'water under the bridge' },
        ],
    },
    {
        note: 'Doomfist & Moira — ambitions',
        lines: [
            { folder: 'Moira', needle: 'regained control of Talon' },
            { folder: 'Doomfist', needle: 'bold enough to remain' },
            { folder: 'Moira', needle: 'briefing' },
        ],
    },
    {
        note: 'Doomfist & Sombra',
        lines: [
            { folder: 'Sombra', needle: "don't know what to do with Sigma" },
            { folder: 'Doomfist', needle: 'do well in Gr' },
            { folder: 'Sombra', needle: "who'll protect him" },
            { folder: 'Doomfist', needle: 'If you truly value him' },
        ],
    },
    {
        note: 'Doomfist & Orisa — weapons',
        lines: [
            { folder: 'Doomfist', needle: 'lack the strength to wield' },
            { folder: 'Orisa', needle: 'did not make me weak' },
        ],
    },
    {
        note: 'Doomfist & Orisa — Efi',
        lines: [
            { folder: 'Doomfist', needle: 'reconsidered my offer' },
            { folder: 'Orisa', needle: 'Efi will never join you' },
            { folder: 'Doomfist', needle: 'no use for her after all' },
        ],
    },
    {
        note: 'Doomfist & Torbjörn',
        lines: [
            { folder: 'Doomfist', needle: 'claw hand' },
            { folder: 'Torbjörn', needle: 'ultra powerful gauntlets' },
            { folder: 'Doomfist', needle: 'No, you cannot' },
        ],
    },
    {
        note: 'Doomfist & Venture',
        lines: [
            { folder: 'Venture', needle: 'ancient ruins' },
            { folder: 'Doomfist', needle: 'none of your concern' },
            { folder: 'Venture', needle: 'falls into your hands' },
            { folder: 'Doomfist', needle: 'Let the matter rest' },
        ],
    },
    {
        note: 'Doomfist, Lúcio & Orisa',
        lines: [
            { folder: 'Orisa', needle: 'not wanted here' },
            { folder: 'Doomfist', needle: 'Numbani was merely the beginning' },
            { folder: 'Lúcio', needle: 'buy tickets this time' },
        ],
    },
    {
        note: 'Sombra & Emre',
        lines: [
            { folder: 'Sombra', needle: "hope I can't track you down" },
            { folder: 'Emre', needle: 'beyond the unseen' },
            { folder: 'Emre', needle: 'truth will be revealed' },
        ],
    },
    {
        note: 'Sombra & Illari',
        lines: [
            { folder: 'Sombra', needle: 'Anyone suspicious reach out' },
            { folder: 'Illari', needle: 'so invested' },
            { folder: 'Sombra', needle: 'looking out for you' },
            { folder: 'Illari', needle: 'not the full story' },
        ],
    },
    {
        note: 'Sombra & Moira',
        lines: [
            { folder: 'Sombra', needle: 'friends, not lab rats' },
            { folder: 'Moira', needle: 'subjective expression of opinion' },
            { folder: 'Sombra', needle: 'worth a shot' },
        ],
    },
    {
        note: 'Sombra & Sigma',
        lines: [
            { folder: 'Sombra', needle: 'holding up all right' },
            { folder: 'Sigma', needle: 'quieter, today' },
            { folder: 'Sombra', needle: 'stays that way' },
            { folder: 'Sigma', needle: 'greatly appreciated' },
        ],
    },
    {
        note: 'Sombra & Widowmaker',
        lines: [
            { folder: 'Sombra', needle: 'Sigma missed you' },
            { folder: 'Widowmaker', needle: 'remembers me at all' },
            { folder: 'Sombra', needle: 'prima ballerina' },
            { folder: 'Widowmaker', needle: 'remember my steps' },
        ],
    },
    {
        note: 'Sombra & Zarya',
        lines: [
            { folder: 'Sombra', needle: 'staying in touch' },
            { folder: 'Zarya', needle: 'Heard, or hacked' },
            { folder: 'Sombra', needle: 'Lynx could hide' },
        ],
    },
    {
        note: 'Sombra, Mauga & Widowmaker',
        lines: [
            { folder: 'Widowmaker', needle: 'big mouth one and two' },
            { folder: 'Mauga', needle: "I'm number one" },
            { folder: 'Sombra', needle: "That's my spot" },
            { folder: 'Widowmaker', needle: 'imbeciles' },
        ],
    },
    {
        note: 'Sombra, Baptiste & Cassidy',
        lines: [
            { folder: 'Sombra', needle: 'two favorite traitors' },
            { folder: 'Cassidy', needle: 'burn some bridges' },
            { folder: 'Sombra', needle: 'might cross them' },
            { folder: 'Baptiste', needle: 'even better up close' },
        ],
    },
    {
        note: 'Vendetta & Cassidy',
        lines: [
            { folder: 'Vendetta', needle: 'sparks a rage I cannot contain' },
            { folder: 'Cassidy', needle: "I've been a part of that" },
            { folder: 'Vendetta', needle: 'what I should have won' },
            { folder: 'Cassidy', needle: 'same damn thing' },
        ],
    },
    {
        note: 'Vendetta & D.Va',
        lines: [
            { folder: 'D.Va', needle: 'call yourself a mech slayer' },
            { folder: 'Vendetta', needle: "I don't call myself one" },
            { folder: 'D.Va', needle: 'Tokki and I love crushing' },
        ],
    },
    {
        note: 'Vendetta & Hanzo',
        lines: [
            { folder: 'Vendetta', needle: 'Letting children fight your battles' },
            { folder: 'Hanzo', needle: 'petty conflict' },
            { folder: 'Vendetta', needle: 'Cowardice incarnate' },
            { folder: 'Hanzo', needle: 'Accept that your war is over' },
        ],
    },
    {
        note: 'Vendetta & Junkrat',
        lines: [
            { folder: 'Junkrat', needle: 'find a fuse to light' },
            { folder: 'Vendetta', needle: 'nothing left to burn' },
        ],
    },
    {
        note: 'Vendetta & Zenyatta',
        lines: [
            { folder: 'Zenyatta', needle: 'will not find closure' },
            { folder: 'Vendetta', needle: 'even a monk mocks me' },
            { folder: 'Zenyatta', needle: 'Your war began within' },
        ],
    },
    {
        note: 'Brigitte & Cassidy',
        lines: [
            { folder: 'Brigitte', needle: 'never too late to make a change' },
            { folder: 'Cassidy', needle: 'simpler out on the road' },
            { folder: 'Brigitte', needle: "isn't your place, too" },
            { folder: 'Cassidy', needle: 'little Lindholm' },
        ],
    },
    {
        note: 'Brigitte & D.Va',
        lines: [
            { folder: 'Brigitte', needle: "Yuna's mech is really cool" },
            { folder: 'D.Va', needle: "wouldn't mind if you ask" },
        ],
    },
    {
        note: 'Brigitte & Torbjörn',
        lines: [
            { folder: 'Torbjörn', needle: 'Isak won another' },
            { folder: 'Brigitte', needle: 'carry on the torch' },
        ],
    },
    {
        note: 'Brigitte & Illari',
        lines: [
            { folder: 'Illari', needle: 'naming your next pet Hasselback' },
            { folder: 'Brigitte', needle: "Hasselback is a boy's name" },
        ],
    },
    {
        note: 'Mauga & Baptiste',
        lines: [
            { folder: 'Mauga', needle: "didn't have to kill you" },
            { folder: 'Baptiste', needle: "I'm touched" },
        ],
    },
    {
        note: 'Mauga & Junker Queen',
        lines: [
            { folder: 'Junker Queen', needle: 'Vendetta, or Doomfist' },
            { folder: 'Mauga', needle: 'keeps things more interesting' },
            { folder: 'Junker Queen', needle: 'loyal to me' },
            { folder: 'Mauga', needle: 'best tyrant win' },
        ],
    },
    {
        note: 'Mauga & Moira',
        lines: [
            { folder: 'Mauga', needle: 'looking up in Talon' },
            { folder: 'Moira', needle: 'stalling my long term projects' },
        ],
    },
    {
        note: 'Mauga & Widowmaker',
        lines: [
            { folder: 'Mauga', needle: "couldn't stay away from Talon" },
            { folder: 'Widowmaker', needle: 'Not in the slightest' },
        ],
    },
    {
        note: 'Ramattra & Ashe',
        lines: [
            { folder: 'Ashe', needle: 'stunt you pulled in Vegas' },
            { folder: 'Ramattra', needle: 'promise of the future' },
        ],
    },
    {
        note: 'Ramattra & Echo',
        lines: [
            { folder: 'Ramattra', needle: 'owe to humans' },
            { folder: 'Echo', needle: 'Fairness' },
        ],
    },
    {
        note: 'Ramattra & Roadhog',
        lines: [
            { folder: 'Ramattra', needle: 'lie in your scrapyards' },
            { folder: 'Roadhog', needle: 'Lost count' },
            { folder: 'Ramattra', needle: 'burn it into your memory' },
        ],
    },
    {
        note: 'Ramattra & Zenyatta',
        lines: [
            { folder: 'Zenyatta', needle: "Vendetta's conquest" },
            { folder: 'Ramattra', needle: 'saved them in time' },
            { folder: 'Zenyatta', needle: 'Many forces were at play' },
            { folder: 'Ramattra', needle: 'fate of our race' },
        ],
    },
    {
        note: 'Winston & Athena',
        lines: [
            { folder: 'Winston', needle: 'hear your voice again, Athena' },
        ],
    },
    {
        note: 'Winston & Echo',
        lines: [
            { folder: 'Winston', needle: 'gotten Athena back' },
            { folder: 'Echo', needle: 'do the same for me' },
        ],
    },
    {
        note: 'Winston & Moira',
        lines: [
            { folder: 'Moira', needle: 'So you succeeded' },
            { folder: 'Winston', needle: 'stopping criminals like you' },
            { folder: 'Moira', needle: 'recall a different story' },
            { folder: 'Winston', needle: 'how this one ends' },
        ],
    },
    {
        note: 'Winston & Tracer',
        lines: [
            { folder: 'Tracer', needle: 'Can you believe it, big guy' },
            { folder: 'Winston', needle: "feels like I'm dreaming" },
            { folder: 'Tracer', needle: "I'll pinch you" },
            { folder: 'Winston', needle: 'sink in eventually' },
        ],
    },
    {
        note: 'Widowmaker & Ana',
        lines: [
            { folder: 'Ana', needle: 'going back to Talon' },
            { folder: 'Widowmaker', needle: 'simply embraced it' },
            { folder: 'Ana', needle: 'turning in his grave' },
            { folder: 'Widowmaker', needle: "perfectly still in yours" },
        ],
    },
    {
        note: 'Widowmaker & Moira',
        lines: [
            { folder: 'Moira', needle: 'left alone now' },
            { folder: 'Widowmaker', needle: 'do not appreciate your tone' },
            { folder: 'Moira', needle: 'newfound spine' },
            { folder: 'Widowmaker', needle: "latest 'enhancements'" },
            { folder: 'Moira', needle: 'undergo further procedures' },
            { folder: 'Widowmaker', needle: "won't fall prey" },
            { folder: 'Moira', needle: 'when the instability begins' },
        ],
    },
    {
        note: 'Wuyang & Anran',
        lines: [
            { folder: 'Wuyang', needle: 'finally take a break' },
            { folder: 'Anran', needle: 'just getting started' },
            { folder: 'Wuyang', needle: 'Come on' },
        ],
    },
    {
        note: 'Wuyang & Cassidy',
        lines: [
            { folder: 'Wuyang', needle: 'advice you gave me about Juno' },
            { folder: 'Cassidy', needle: 'Things turn out how you hoped' },
            { folder: 'Wuyang', needle: 'put her feelings first' },
        ],
    },
    {
        note: 'Wuyang & Juno',
        lines: [
            { folder: 'Juno', needle: 'set up another date' },
            { folder: 'Wuyang', needle: "wouldn't it be the first one" },
            { folder: 'Juno', needle: "Reinhardt and Ana's dance" },
            { folder: 'Wuyang', needle: "that's what you were talking about" },
        ],
    },
    {
        note: 'Zenyatta & D.Mon',
        lines: [
            { folder: 'D.Mon', needle: 'fraud running the MEKA' },
            { folder: 'Zenyatta', needle: 'one to fear' },
        ],
    },
    {
        note: 'Zenyatta & Doctrine',
        lines: [
            { folder: 'Doctrine', needle: 'malady and decline' },
            { folder: 'Zenyatta', needle: 'Cheating death may keep one alive' },
        ],
    },
    {
        note: 'Zenyatta & Freja',
        lines: [
            { folder: 'Freja', needle: "What's a bot need to pray for" },
            { folder: 'Zenyatta', needle: 'no greater unifier than faith' },
            { folder: 'Freja', needle: 'lost mine a long time ago' },
        ],
    },
    {
        note: 'Orisa & Torbjörn',
        lines: [
            { folder: 'Orisa', needle: 'impressed with your defense systems' },
            { folder: 'Torbjörn', needle: 'fine craftsmanship' },
            { folder: 'Orisa', needle: 'install her improvements' },
            { folder: 'Torbjörn', needle: 'wait just a moment' },
        ],
    },
    {
        note: 'Orisa & Tracer',
        lines: [
            { folder: 'Tracer', needle: 'cut Sojourn some slack' },
            { folder: 'Orisa', needle: 'will surely be worse' },
        ],
    },
    {
        note: 'Emre & Freja',
        lines: [
            { folder: 'Emre', needle: 'back to bounty hunting' },
            { folder: 'Freja', needle: "if you'd have me" },
            { folder: 'Emre', needle: 'hell and high water' },
            { folder: 'Freja', needle: "why I want to come" },
        ],
    },
];

function coreKey(text) {
    const cleaned = String(text || '')
        .replace(/_/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const onlyParen = cleaned.match(/^\((.+)\)$/);
    let s = (onlyParen ? onlyParen[1] : text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/\*+/g, ' ')
        .replace(/\[.*?\]/g, ' ');
    if (!onlyParen) s = s.replace(/\([^)]*\)/g, ' ');
    return s.replace(/[^a-z0-9]+/g, '');
}

function labelToSubtitles(label) {
    let s = String(label || '')
        .replace(/_/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    s = s.replace(/\s+_([^_]+)_\s*/g, ' "$1" ');
    return s;
}

function folderToHeroId(folder, manifestHeroes) {
    const map = {
        'D.Va': 'D.va',
        'D.Mon': 'D.mon',
        'Soldier_ 76': 'Soldier 76',
        Lucio: 'Lúcio',
    };
    if (map[folder]) return map[folder];
    return resolveManifestHeroId(folder, manifestHeroes) || folder;
}

function indexMatchTalk() {
    const rows = [];
    const heroes = fs.readdirSync(EXTRACT_ROOT, { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const heroEnt of heroes) {
        const walk = (dir) => {
            for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, ent.name);
                if (ent.isDirectory()) {
                    walk(full);
                    continue;
                }
                if (!/\.ogg$/i.test(ent.name)) continue;
                const rel = path.relative(EXTRACT_ROOT, full).replace(/\\/g, '/');
                if (!rel.includes('/MatchTalk/')) continue;
                const labeled = ent.name.match(/\.0B2-(.+)\.ogg$/i);
                const emotion = rel.match(/MatchTalk\/([^/]+)\//);
                let label = labeled ? labeled[1] : '';
                let mode = '0B2';
                if (!label && /\.03F\./i.test(ent.name)) {
                    label = emotion ? emotion[1] : ent.name;
                    mode = '03F';
                }
                if (!label) continue;
                rows.push({
                    heroFolder: heroEnt.name,
                    label,
                    key: coreKey(label),
                    source: full,
                    mode,
                });
            }
        };
        const talk = path.join(EXTRACT_ROOT, heroEnt.name, 'MatchTalk');
        if (fs.existsSync(talk)) walk(talk);
    }
    return rows;
}

function findHit(pool, folder, needle, mode) {
    const want = coreKey(needle);
    if (want.length < 6) return null;
    const folderNorm = coreKey(folder);
    const heroRows = pool.filter(
        (r) => coreKey(r.heroFolder) === folderNorm && (mode ? r.mode === mode : r.mode === '0B2'),
    );
    let best = null;
    let bestScore = Infinity;
    for (const row of heroRows) {
        let score = Infinity;
        if (row.key === want) score = 0;
        else if (row.key.includes(want)) score = 1 + (row.key.length - want.length);
        else if (want.includes(row.key) && row.key.length >= 12) score = 2 + (want.length - row.key.length);
        else {
            const n = Math.min(18, want.length, row.key.length);
            if (n >= 10 && (row.key.startsWith(want.slice(0, n)) || want.startsWith(row.key.slice(0, n)))) {
                score = 5 + Math.abs(row.key.length - want.length);
            }
        }
        if (score < bestScore) {
            bestScore = score;
            best = row;
        }
    }
    return bestScore < 80 ? best : null;
}

function atlasVoiceName(hero, label) {
    const prefix = String(hero).replace(/ /g, '_');
    const body = labelToSubtitles(label).replace(/[\\/:*?"<>|]/g, '').replace(/ /g, '_');
    return `${prefix}_-_${body}.ogg`;
}

async function copyVoice(hero, hit) {
    const atlas = atlasVoiceName(hero, hit.label);
    const dest = path.join(VOICELINES_DIR, atlas);
    if (!dryRun) {
        await fsp.mkdir(VOICELINES_DIR, { recursive: true });
        if (!fs.existsSync(dest)) await fsp.copyFile(hit.source, dest);
    }
    return atlas;
}

function makeLine(hero, subtitles, voice) {
    return {
        id: createDialogueLineId(),
        hero,
        voice: voice || '',
        voicePrefix: '',
        subtitles,
        render: 'Heroic.png',
        era: 'Overwatch',
        status: 'active',
    };
}

function lineAlready(conv, hero, needle) {
    const want = coreKey(needle);
    return (conv.lines || []).find(
        (l) => l.hero === hero && (coreKey(l.subtitles) === want || coreKey(l.subtitles).includes(want) || want.includes(coreKey(l.subtitles))),
    );
}

function conversationCovers(conversations, lines) {
    return conversations.find((c) => {
        if (c.entryType === 'chatter') return false;
        return lines.every((line) =>
            (c.lines || []).some((existing) => {
                if (existing.hero !== line.hero) return false;
                const a = coreKey(existing.subtitles);
                const b = coreKey(line.subtitles);
                if (!a || !b) return false;
                return a === b || a.includes(b) || b.includes(a);
            }),
        );
    });
}

async function buildLines(spec, pool, manifestHeroes) {
    const lines = [];
    const missing = [];
    for (const slot of spec.lines) {
        const hit = findHit(pool, slot.folder, slot.needle, slot.mode);
        if (!hit) {
            missing.push(`${slot.folder}: ${slot.needle}`);
            continue;
        }
        const hero = folderToHeroId(slot.folder, manifestHeroes);
        const voice = await copyVoice(hero, hit);
        const subtitles = slot.mode === '03F' ? labelToSubtitles(hit.label) : labelToSubtitles(hit.label);
        const line = makeLine(hero, subtitles, voice);
        line._source = hit.source;
        lines.push(line);
    }
    return { lines, missing };
}

async function ensureAnimalPath(conv, pool, manifestHeroes, spec) {
    const hero = folderToHeroId(spec.folder, manifestHeroes);
    if ((conv.paths || []).some((p) => p.label === spec.label)) {
        console.log(`[animals] ${spec.label} already present`);
        return;
    }
    if (lineAlready(conv, hero, spec.needle) && (conv.paths || []).some((p) => p.label === spec.label)) return;
    const hit = findHit(pool, spec.folder, spec.needle);
    if (!hit) {
        console.warn(`[animals] missing ${spec.folder} / ${spec.needle}`);
        return;
    }
    const opener = (conv.lines || []).find((l) => /favorite animal/i.test(l.subtitles) && l.hero === 'Lúcio');
    const closer = (conv.lines || []).find((l) => /i can see it/i.test(l.subtitles) && l.hero === 'Lúcio');
    if (!opener || !closer) {
        console.warn('[animals] missing opener or closer');
        return;
    }
    const voice = await copyVoice(hero, hit);
    const line = makeLine(hero, labelToSubtitles(hit.label), voice);
    conv.lines.push(line);
    if (!Array.isArray(conv.paths)) conv.paths = [];
    conv.paths.push({
        id: createDialoguePathId(),
        label: spec.label,
        lineIds: [opener.id, line.id, closer.id],
    });
    console.log(`[animals] added ${spec.label}`);
}

async function ensureSharedPath(conversations, pool, manifestHeroes, spec) {
    const conv = conversations.find((c) => c.name === spec.conversation && c.entryType !== 'chatter');
    if (!conv) {
        console.warn(`[path] missing ${spec.conversation}`);
        return;
    }
    if ((conv.paths || []).some((p) => p.label === spec.pathLabel)) {
        console.log(`[path] ${spec.conversation} — ${spec.pathLabel} already present`);
        return;
    }
    const sharedIds = [];
    for (const slot of spec.shared) {
        const hero = folderToHeroId(slot.folder, manifestHeroes);
        const existing = lineAlready(conv, hero, slot.needle);
        if (!existing) {
            console.warn(`[path] ${spec.conversation} missing shared ${slot.folder} / ${slot.needle}`);
            return;
        }
        sharedIds.push(existing.id);
    }
    const built = await buildLines({ lines: spec.add }, pool, manifestHeroes);
    if (built.missing.length) {
        console.warn(`[path] ${spec.conversation} missing ${built.missing.join('; ')}`);
        return;
    }
    for (const line of built.lines) delete line._source;
    conv.lines.push(...built.lines);
    if (!Array.isArray(conv.paths) || conv.paths.length === 0) {
        conv.paths = [
            {
                id: createDialoguePathId(),
                label: spec.originalLabel,
                lineIds: (conv.lines || [])
                    .filter((l) => !built.lines.includes(l))
                    .map((l) => l.id),
            },
        ];
    }
    conv.paths.push({
        id: createDialoguePathId(),
        label: spec.pathLabel,
        lineIds: [...sharedIds, ...built.lines.map((l) => l.id)],
    });
    console.log(`[path] ${spec.conversation} — added "${spec.pathLabel}"`);
}

async function main() {
    if (!fs.existsSync(EXTRACT_ROOT)) {
        console.error(`Missing extract ${EXTRACT_ROOT}`);
        process.exit(1);
    }
    const manifestHeroes = await loadManifestHeroIds();
    const pool = indexMatchTalk();
    console.log(`MatchTalk clips: ${pool.length}`);
    console.log(dryRun ? 'DRY RUN' : 'WRITE');

    const raw = JSON.parse(await fsp.readFile(CONVERSATIONS_PATH, 'utf8'));
    const conversations = Array.isArray(raw) ? raw : raw.conversations || [];

    const animals = conversations.find((c) => c.name === 'Favorite Animals' && c.entryType !== 'chatter');
    if (!animals) throw new Error('Favorite Animals missing');
    await ensureAnimalPath(animals, pool, manifestHeroes, {
        folder: 'Hudson',
        needle: 'pigeons get a bad rap',
        label: 'Hudson',
    });
    await ensureAnimalPath(animals, pool, manifestHeroes, {
        folder: 'Vendetta',
        needle: 'for her resilience',
        label: 'Resilience',
    });
    await ensureAnimalPath(animals, pool, manifestHeroes, {
        folder: 'Echo',
        needle: 'favorite is the pupfish',
        label: 'Echo — Pupfish',
    });
    await ensureAnimalPath(animals, pool, manifestHeroes, {
        folder: 'Echo',
        needle: 'pink orchid mantis',
        label: 'Echo — Orchid mantis',
    });
    await ensureAnimalPath(animals, pool, manifestHeroes, {
        folder: 'Echo',
        needle: 'Siberian tiger',
        label: 'Echo — Siberian tiger',
    });

    await ensureSharedPath(conversations, pool, manifestHeroes, {
        conversation: 'Your Awakening',
        pathLabel: 'Felt like waking up from a bad dream',
        originalLabel: '',
        shared: [{ folder: 'Echo', needle: 'remember of your Awakening' }],
        add: [{ folder: 'Hudson', needle: 'wakin up from a bad dream' }],
    });
    await ensureSharedPath(conversations, pool, manifestHeroes, {
        conversation: 'Being in Charge',
        pathLabel: 'Nobody was talking to you',
        originalLabel: 'A lot in common',
        shared: [
            { folder: 'Junker Queen', needle: 'killers and madmen' },
            { folder: 'Doomfist', needle: 'welcome the challenge' },
        ],
        add: [
            { folder: 'Junkrat', needle: 'When Roadhog hits somebody' },
            { folder: 'Junker Queen', needle: 'no one was talking to you' },
        ],
    });
    await ensureSharedPath(conversations, pool, manifestHeroes, {
        conversation: 'Mech Slayer',
        pathLabel: 'King, Casino, or Overlord',
        originalLabel: '',
        shared: [
            { folder: 'D.Va', needle: 'mech slayer' },
            { folder: 'Vendetta', needle: "I don't call myself one" },
        ],
        add: [{ folder: 'D.Va', needle: 'King, Casino, or Overlord' }],
    });

    let nextNum = nextConversationNumber(conversations);
    let added = 0;
    let skipped = 0;
    const problems = [];

    for (const spec of DIALOGUES) {
        const built = await buildLines(spec, pool, manifestHeroes);
        if (built.missing.length || !built.lines.length) {
            problems.push(`${spec.note}: ${built.missing.join('; ') || 'no lines'}`);
            console.warn(`  ! ${spec.note}`);
            for (const m of built.missing) console.warn(`      ${m}`);
            continue;
        }
        const dup = conversationCovers(conversations, built.lines);
        if (dup) {
            skipped += 1;
            let refreshed = 0;
            if (!dryRun) {
                for (const line of built.lines) {
                    const existing = (dup.lines || []).find((row) => {
                        if (row.hero !== line.hero) return false;
                        const a = coreKey(row.subtitles);
                        const b = coreKey(line.subtitles);
                        return a && b && (a === b || a.includes(b) || b.includes(a));
                    });
                    if (!existing?.voice || !line._source) continue;
                    await fsp.copyFile(line._source, path.join(VOICELINES_DIR, existing.voice));
                    refreshed += 1;
                }
            }
            console.log(`  ~ ${spec.note} ≈ ${dup.name}${refreshed ? ` (audio ${refreshed})` : ''}`);
            continue;
        }
        const name = String(nextNum);
        nextNum += 1;
        const conv = buildBlankConversationRecord();
        conv.name = name;
        conv.eraName = ERA;
        conv.tags = ['Overwatch', 'Season 6'];
        conv.scene = DEFAULT_DIALOGUE_SCENE;
        conv.lines = built.lines.map((line) => {
            const next = { ...line };
            delete next._source;
            return next;
        });
        conversations.push(conv);
        added += 1;
        console.log(`  + ${name}  ${spec.note}  (${built.lines.length})`);
    }

    if (!dryRun) {
        const payload = Array.isArray(raw) ? conversations : { ...raw, conversations };
        await fsp.writeFile(CONVERSATIONS_PATH, `${JSON.stringify(payload, null, 2)}\n`);
        const assets = await scanTheaterAssets();
        await fsp.writeFile(THEATER_MANIFEST, `${JSON.stringify(assets, null, 2)}\n`);
        console.log(`[timeline] pin Hudson birthday to path "Hudson" on ${animals.id}`);
    }

    console.log(`\n${dryRun ? 'DRY RUN' : 'WRITE'} done`);
    console.log(`  placeholders: ${added}`);
    console.log(`  already in theater: ${skipped}`);
    console.log(`  problems: ${problems.length}`);
    for (const p of problems) console.log(`    ${p}`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
