/* Checks mentions, places, step numbers and empty steps. Run with: npm run test:details */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { markMentions, mentioned, typedMention } from '../js/modules/mentions.ts';
import { cleanLink, cleanLocations, cleanPlace, mapLink, newMeetingLink } from '../js/modules/places.ts';
import { blockTone, emptied, emptyStep } from '../js/modules/blocks.ts';
import { stepLabels } from '../js/modules/paths.ts';

const people = [{ id: '1', name: 'Ann' }, { id: '2', name: 'Ann Lee' }, { id: '3', name: 'Νίκος Παπάς' }, { id: '4', name: 'A. <b>' }];
const ids = text => mentioned(text, people).map(person => person.id).join('');

test('mentions: whole names only, the longest one wins', () => {
  assert.equal(ids('Hi @Ann Lee, and @νίκος παπάς!'), '23');
  assert.equal(ids('@Ann, look'), '1');
  assert.equal(ids('@Anna, mail me at x@Ann or bo.@Ann'), '');
  assert.equal(ids('nobody'), '');
  assert.deepEqual(mentioned('@Ann', []), []);
});

test('mentions: the text stays safe', () => {
  assert.equal(markMentions('<i>@Ann</i> @A. <b> & x', people), '&lt;i&gt;<span class="mention">@Ann</span>&lt;/i&gt; <span class="mention">@A. &lt;b&gt;</span> &amp; x');
  assert.equal(markMentions(null, people), '');
});

test('mentions: what is being typed', () => {
  assert.deepEqual(typedMention('Ask @An', 7), { from: 4, query: 'An' });
  assert.deepEqual(typedMention('@', 1), { from: 0, query: '' });
  assert.equal(typedMention('me@home', 7), null);
  assert.equal(typedMention('Ask @An', 3), null);
});

test('places: a pin needs both numbers, and a place needs a name or an address', () => {
  assert.equal(cleanPlace({ lat: 5 }), null);
  assert.equal(cleanPlace(null), null);
  assert.deepEqual(cleanPlace({ name: ' Store 1 ', lat: '37.97551234', lng: '23.7' }), { id: '', name: 'Store 1', address: '', lat: 37.975512, lng: 23.7 });
  assert.equal(cleanPlace({ name: 'x', lat: 95, lng: 1 }).lat, null);
  assert.equal(cleanPlace({ address: 'Ermou 1, Athens' }).name, 'Ermou 1');
  assert.equal(cleanLocations([{ id: 'a', name: 'A' }, { name: 'no id' }, null]).length, 1);
  assert.match(mapLink(cleanPlace({ name: 'x', lat: 1, lng: 2 })), /query=1%2C2$/);
});

test('links: only web addresses', () => {
  assert.equal(cleanLink(' meet.google.com/abc '), 'https://meet.google.com/abc');
  assert.equal(cleanLink(''), '');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'hello', 'https://user@evil.test/']) assert.throws(() => cleanLink(bad), bad);
  assert.notEqual(newMeetingLink(), newMeetingLink());
});

test('steps inside an If carry its number and the option', () => {
  const inside = (choice, option) => ({ within: { choice, option } });
  const blocks = [{ id: 'a', type: 'text' }, { id: 'c', type: 'choice', options: ['X', 'Y'] },
    { id: 'x1', type: 'text', ...inside('c', 0) }, { id: 'x2', type: 'text', ...inside('c', 0) }, { id: 'y1', type: 'text', ...inside('c', 1) }, { id: 'z', type: 'ack' }];
  assert.deepEqual(stepLabels(blocks), ['1', '2', '2A.1', '2A.2', '2B.1', '3']);
});

test('examples are not content: a step nobody wrote in cannot be published', () => {
  const blank = emptied({ title: 'Example', body: 'Example', options: ['A', 'B'], items: ['x'], pairs: [{ left: 'a', right: 'b' }], correctIndex: 1 });
  assert.deepEqual(blank, { title: '', body: '', options: ['', ''], items: [], pairs: [{ left: '', right: '' }], correctIndex: 1 });
  const name = type => type;
  assert.match(emptyStep([{ id: 'a', type: 'text', body: 'ok' }, { id: 'b', type: 'text', body: ' ' }], name), /2 \(text\)/);
  assert.equal(emptyStep([{ id: 'a', type: 'image', media: { id: 'm' } }, { id: 'b', type: 'steps', items: ['x'] }], name), '');
});

test('every block type has its own colour', () => {
  const css = fs.readFileSync('css/modules.css', 'utf8');
  const tones = ['text', 'steps', 'image', 'video', 'audio', 'checklist', 'quiz', 'multi', 'match', 'order', 'typed', 'choice', 'attachment', 'ack'].map(blockTone);
  assert.equal(new Set(tones).size, tones.length);
  for (const tone of tones) assert.match(css, new RegExp(`\\.${tone}\\b`));
});
