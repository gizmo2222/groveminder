// Firestore rules tests. Run from tests\ with: npm run test:rules
// Uses the local emulator and a demo- project id, so no live project is touched.
import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, collection,
  serverTimestamp, Timestamp, writeBatch,
} from 'firebase/firestore';

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-groveminder',
    firestore: {
      rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'),
      host: '127.0.0.1',
      port: 8085,
    },
  });
});
after(async () => { await env.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins/boss'), { note: 'operator' });
    await setDoc(doc(db, 'config/settings'), { siteName: 'Test' });
    await setDoc(doc(db, 'private/calendar'), { icalUrl: 'https://example.test/secret.ics' });
    await setDoc(doc(db, 'bookings/b1'), { name: 'A', status: 'pending' });
    await setDoc(doc(db, 'testimonials/t1'), { name: 'A', approved: false });
  });
});

const anon = () => env.unauthenticatedContext().firestore();
const user = () => env.authenticatedContext('stranger').firestore();
const admin = () => env.authenticatedContext('boss').firestore();

const booking = (over = {}) => ({
  name: 'Ada', email: 'ada@example.test', phone: '0123', service: 'Garden visit',
  date: '2026-12-01', time: 'Morning', notes: 'Back gate', status: 'pending',
  createdAt: serverTimestamp(), ...over,
});
const testimonial = (over = {}) => ({
  name: 'Ada', role: 'Neighbour', quote: 'Lovely work.', stars: 5,
  approved: false, createdAt: serverTimestamp(), ...over,
});
const without = (obj, ...keys) => {
  const o = { ...obj };
  for (const k of keys) delete o[k];
  return o;
};
const addBooking = (data) => addDoc(collection(anon(), 'bookings'), data);
const addTestimonial = (data) => addDoc(collection(anon(), 'testimonials'), data);

// ── admins ──
test('admins: a user reads their own entry', () =>
  assertSucceeds(getDoc(doc(admin(), 'admins/boss'))));
test('admins: a user cannot read another entry', () =>
  assertFails(getDoc(doc(user(), 'admins/boss'))));
test('admins: nobody can write, not even an admin', () =>
  assertFails(setDoc(doc(admin(), 'admins/stranger'), { note: 'x' })));
test('admins: a user cannot make themselves an admin', () =>
  assertFails(setDoc(doc(user(), 'admins/stranger'), { note: 'x' })));

// ── config ──
test('config: anyone reads settings', () =>
  assertSucceeds(getDoc(doc(anon(), 'config/settings'))));
test('config: an admin writes settings', () =>
  assertSucceeds(setDoc(doc(admin(), 'config/settings'), { siteName: 'New' })));
test('config: a signed-in non-admin cannot write', () =>
  assertFails(setDoc(doc(user(), 'config/settings'), { siteName: 'Hacked' })));
test('config: an anonymous visitor cannot write', () =>
  assertFails(setDoc(doc(anon(), 'config/settings'), { siteName: 'Hacked' })));
test('config: the secret iCal address cannot be stored in public settings', () =>
  assertFails(setDoc(doc(admin(), 'config/settings'),
    { siteName: 'New', icalUrl: 'https://example.test/s.ics' })));
const PAY_SERVICES = { services: [{ id: 'tidy', name: 'Garden Tidy', payLink: 'https://buy.stripe.com/t' }] };
test('B6: an admin saves a service with a payment link', () =>
  assertSucceeds(setDoc(doc(admin(), 'config/settings'), PAY_SERVICES)));
test('B6: a signed-in non-admin cannot set a payment link', () =>
  assertFails(setDoc(doc(user(), 'config/settings'), PAY_SERVICES)));
test('B6: an anonymous visitor cannot set a payment link', () =>
  assertFails(setDoc(doc(anon(), 'config/settings'), PAY_SERVICES)));

// ── private ──
test('private: an admin reads and writes', async () => {
  await assertSucceeds(getDoc(doc(admin(), 'private/calendar')));
  await assertSucceeds(setDoc(doc(admin(), 'private/calendar'),
    { icalUrl: 'https://example.test/new.ics' }));
});
test('private: a signed-in non-admin cannot read', () =>
  assertFails(getDoc(doc(user(), 'private/calendar'))));
test('private: an anonymous visitor cannot read', () =>
  assertFails(getDoc(doc(anon(), 'private/calendar'))));
test('private: a signed-in non-admin cannot write', () =>
  assertFails(setDoc(doc(user(), 'private/calendar'), { icalUrl: 'x' })));

// ── testimonials ──
test('testimonials: a visitor submits a well-formed entry', () =>
  assertSucceeds(addTestimonial(testimonial())));
test('testimonials: role is optional', () =>
  assertSucceeds(addTestimonial(without(testimonial(), 'role'))));
test('testimonials: a visitor cannot self-approve', () =>
  assertFails(addTestimonial(testimonial({ approved: true }))));
test('testimonials: extra fields are rejected', () =>
  assertFails(addTestimonial(testimonial({ html: '<b>x</b>' }))));
test('testimonials: a required field is missing', () =>
  assertFails(addTestimonial(without(testimonial(), 'quote'))));
test('testimonials: stars outside 1 to 5, or not whole', async () => {
  await assertFails(addTestimonial(testimonial({ stars: 6 })));
  await assertFails(addTestimonial(testimonial({ stars: 0 })));
  await assertFails(addTestimonial(testimonial({ stars: 4.5 })));
});
test('testimonials: empty name or oversized text', async () => {
  await assertFails(addTestimonial(testimonial({ name: '' })));
  await assertFails(addTestimonial(testimonial({ name: 'x'.repeat(101) })));
  await assertFails(addTestimonial(testimonial({ role: 'x'.repeat(101) })));
  await assertFails(addTestimonial(testimonial({ quote: 'x'.repeat(2001) })));
});
test('testimonials: a quote at the size limit is accepted', () =>
  assertSucceeds(addTestimonial(testimonial({ quote: 'x'.repeat(2000) }))));
test('testimonials: a client-chosen timestamp is rejected', () =>
  assertFails(addTestimonial(testimonial({ createdAt: Timestamp.fromMillis(0) }))));
test('testimonials: visitors cannot read, update or delete', async () => {
  await assertFails(getDoc(doc(anon(), 'testimonials/t1')));
  await assertFails(updateDoc(doc(anon(), 'testimonials/t1'), { approved: true }));
  await assertFails(updateDoc(doc(user(), 'testimonials/t1'), { approved: true }));
  await assertFails(deleteDoc(doc(user(), 'testimonials/t1')));
});
test('testimonials: an admin reads, approves and deletes', async () => {
  await assertSucceeds(getDoc(doc(admin(), 'testimonials/t1')));
  await assertSucceeds(updateDoc(doc(admin(), 'testimonials/t1'), { approved: true }));
  await assertSucceeds(deleteDoc(doc(admin(), 'testimonials/t1')));
});

// ── bookings ──
test('bookings: a visitor submits a well-formed request', () =>
  assertSucceeds(addBooking(booking())));
test('bookings: optional fields may be left out', () =>
  assertSucceeds(addBooking(without(booking(), 'phone', 'time', 'notes'))));
test('bookings: a visitor cannot pre-confirm', () =>
  assertFails(addBooking(booking({ status: 'confirmed' }))));
test('bookings: extra fields are rejected', () =>
  assertFails(addBooking(booking({ price: 0 }))));
test('bookings: a required field is missing', () =>
  assertFails(addBooking(without(booking(), 'email'))));
test('bookings: malformed email or date', async () => {
  await assertFails(addBooking(booking({ email: 'not-an-email' })));
  await assertFails(addBooking(booking({ email: 'a b@c.d' })));
  await assertFails(addBooking(booking({ date: 'tomorrow' })));
  await assertFails(addBooking(booking({ date: 20261201 })));
});
test('bookings: oversized fields', async () => {
  await assertFails(addBooking(booking({ name: 'x'.repeat(101) })));
  await assertFails(addBooking(booking({ email: 'a@b.' + 'c'.repeat(200) })));
  await assertFails(addBooking(booking({ phone: '1'.repeat(41) })));
  await assertFails(addBooking(booking({ service: 'x'.repeat(101) })));
  await assertFails(addBooking(booking({ time: 'x'.repeat(21) })));
  await assertFails(addBooking(booking({ notes: 'x'.repeat(2001) })));
});
test('bookings: a client-chosen timestamp is rejected', () =>
  assertFails(addBooking(booking({ createdAt: Timestamp.fromMillis(0) }))));
test('bookings: visitors cannot read, update or delete', async () => {
  await assertFails(getDoc(doc(anon(), 'bookings/b1')));
  await assertFails(getDoc(doc(user(), 'bookings/b1')));
  await assertFails(updateDoc(doc(user(), 'bookings/b1'), { status: 'confirmed' }));
  await assertFails(deleteDoc(doc(anon(), 'bookings/b1')));
});
test('bookings: an admin reads, confirms and deletes', async () => {
  await assertSucceeds(getDoc(doc(admin(), 'bookings/b1')));
  await assertSucceeds(updateDoc(doc(admin(), 'bookings/b1'), { status: 'confirmed' }));
  await assertSucceeds(deleteDoc(doc(admin(), 'bookings/b1')));
});

// ── everything else ──
test('catch-all: unknown collections are closed, even to an admin', async () => {
  await assertFails(getDoc(doc(admin(), 'other/x')));
  await assertFails(setDoc(doc(admin(), 'other/x'), { a: 1 }));
  await assertFails(setDoc(doc(anon(), 'other/x'), { a: 1 }));
});
test('catch-all: a known collection still works for an admin (control)', () =>
  assertSucceeds(getDoc(doc(admin(), 'config/settings'))));

// ── optional fields: empty strings and wrong types ──
test('testimonials: an empty role is accepted', () =>
  assertSucceeds(addTestimonial(testimonial({ role: '' }))));
test('testimonials: a role at the size limit is accepted', () =>
  assertSucceeds(addTestimonial(testimonial({ role: 'x'.repeat(100) }))));
test('testimonials: role of the wrong type is rejected', async () => {
  await assertFails(addTestimonial(testimonial({ role: 5 })));
  await assertFails(addTestimonial(testimonial({ role: null })));
  await assertFails(addTestimonial(testimonial({ role: ['a'] })));
  await assertFails(addTestimonial(testimonial({ role: { a: 'b' } })));
  await assertFails(addTestimonial(testimonial({ role: true })));
});
test('bookings: empty optional fields are accepted', async () => {
  await assertSucceeds(addBooking(booking({ phone: '' })));
  await assertSucceeds(addBooking(booking({ time: '' })));
  await assertSucceeds(addBooking(booking({ notes: '' })));
  await assertSucceeds(addBooking(booking({ phone: '', time: '', notes: '' })));
});
test('bookings: optional fields at the size limit are accepted', async () => {
  await assertSucceeds(addBooking(booking({ phone: '1'.repeat(40) })));
  await assertSucceeds(addBooking(booking({ time: 'x'.repeat(20) })));
  await assertSucceeds(addBooking(booking({ notes: 'x'.repeat(2000) })));
});
test('bookings: phone of the wrong type is rejected', async () => {
  await assertFails(addBooking(booking({ phone: 123456 })));
  await assertFails(addBooking(booking({ phone: null })));
  await assertFails(addBooking(booking({ phone: ['0123'] })));
});
test('bookings: time of the wrong type is rejected', async () => {
  await assertFails(addBooking(booking({ time: 9 })));
  await assertFails(addBooking(booking({ time: null })));
  await assertFails(addBooking(booking({ time: ['9am'] })));
});
test('bookings: notes of the wrong type is rejected', async () => {
  await assertFails(addBooking(booking({ notes: 42 })));
  await assertFails(addBooking(booking({ notes: null })));
  await assertFails(addBooking(booking({ notes: ['a'] })));
});
test('bookings: required fields may not be empty or the wrong type', async () => {
  await assertFails(addBooking(booking({ name: '' })));
  await assertFails(addBooking(booking({ name: 7 })));
  await assertFails(addBooking(booking({ email: '' })));
  await assertFails(addBooking(booking({ email: 7 })));
  await assertFails(addBooking(booking({ email: null })));
  await assertFails(addBooking(booking({ service: '' })));
  await assertFails(addBooking(booking({ service: 7 })));
  await assertFails(addBooking(booking({ service: ['a'] })));
  await assertFails(addBooking(booking({ date: '' })));
  await assertFails(addBooking(booking({ date: null })));
  await assertFails(addBooking(booking({ date: '2026-12-01x' })));
  await assertFails(addBooking(booking({ date: 'x2026-12-01' })));
  await assertFails(addBooking(booking({ date: '2026-1-01' })));
  await assertFails(addBooking(booking({ status: null })));
  await assertFails(addBooking(booking({ status: 'Pending' })));
  await assertFails(addBooking(booking({ status: '' })));
});
test('bookings: required fields missing one at a time', async () => {
  for (const k of ['name', 'service', 'date', 'status', 'createdAt'])
    await assertFails(addBooking(without(booking(), k)));
});
test('bookings: limits are inclusive', async () => {
  await assertSucceeds(addBooking(booking({ name: 'x'.repeat(100) })));
  await assertSucceeds(addBooking(booking({ service: 'x'.repeat(100) })));
  await assertSucceeds(addBooking(booking({ email: 'a@b.' + 'c'.repeat(196) })));
});
test('bookings: email shapes', async () => {
  await assertFails(addBooking(booking({ email: '@b.c' })));
  await assertFails(addBooking(booking({ email: 'a@@b.c' })));
  await assertFails(addBooking(booking({ email: 'a@bc' })));
  await assertSucceeds(addBooking(booking({ email: 'a.b+c@d.e.f' })));
});
// B29: intake answers, slots q1..q5, each { q, a }
const ans = (q, a) => ({ q, a });
test('bookings: intake answers are accepted', async () => {
  await assertSucceeds(addBooking(booking({ answers: { q1: ans('Garden size?', 'About 20 m') } })));
  await assertSucceeds(addBooking(booking({ answers: { q1: ans('A', ''), q3: ans('C', 'x'.repeat(300)), q5: ans('x'.repeat(100), 'y') } })));
  await assertSucceeds(addBooking(booking({ answers: { q1: ans('A', '1'), q2: ans('B', '2'), q3: ans('C', '3'), q4: ans('D', '4'), q5: ans('E', '5') } })));
});
test('bookings: an unknown or sixth answer slot is rejected', async () => {
  await assertFails(addBooking(booking({ answers: { q6: ans('F', '6') } })));
  await assertFails(addBooking(booking({ answers: { q1: ans('A', '1'), x: ans('X', 'x') } })));
  await assertFails(addBooking(booking({ answers: { q0: ans('A', '1') } })));
});
test('bookings: an answer over 300 or a label over 100 or empty is rejected', async () => {
  await assertFails(addBooking(booking({ answers: { q1: ans('A', 'x'.repeat(301)) } })));
  await assertFails(addBooking(booking({ answers: { q2: ans('x'.repeat(101), 'a') } })));
  await assertFails(addBooking(booking({ answers: { q3: ans('', 'a') } })));
});
test('bookings: an answer slot must be exactly { q, a } of text', async () => {
  await assertFails(addBooking(booking({ answers: { q1: { q: 'A', a: 'b', extra: 'c' } } })));
  await assertFails(addBooking(booking({ answers: { q1: { q: 'A' } } })));
  await assertFails(addBooking(booking({ answers: { q1: { a: 'b' } } })));
  await assertFails(addBooking(booking({ answers: { q1: ans('A', 5) } })));
  await assertFails(addBooking(booking({ answers: { q1: ans(5, 'a') } })));
  await assertFails(addBooking(booking({ answers: { q1: 'A: b' } })));
  await assertFails(addBooking(booking({ answers: { q4: ['A', 'b'] } })));
});
test('bookings: answers must be a map', async () => {
  await assertFails(addBooking(booking({ answers: 'A: b' })));
  await assertFails(addBooking(booking({ answers: [ans('A', 'b')] })));
  await assertFails(addBooking(booking({ answers: null })));
});
// B31: repeat visits, one of three values
test('bookings: each repeat value is accepted', async () => {
  for (const repeat of ['weekly', 'fortnightly', 'monthly']) {
    await assertSucceeds(addBooking(booking({ repeat })));
  }
});
test('bookings: another repeat value, a number or an empty string is rejected', async () => {
  await assertFails(addBooking(booking({ repeat: 'daily' })));
  await assertFails(addBooking(booking({ repeat: 'WEEKLY' })));
  await assertFails(addBooking(booking({ repeat: 7 })));
  await assertFails(addBooking(booking({ repeat: '' })));
  await assertFails(addBooking(booking({ repeat: null })));
});
// B32c: part of the day, morning or afternoon
test('bookings: each part value is accepted, alone and with repeat and answers', async () => {
  for (const part of ['am', 'pm']) {
    await assertSucceeds(addBooking(booking({ part })));
  }
  await assertSucceeds(addBooking(booking({ part: 'pm', repeat: 'weekly', answers: { q1: ans('A', 'b') } })));
});
test('bookings: another part value, a wrong type or an empty string is rejected', async () => {
  await assertFails(addBooking(booking({ part: 'evening' })));
  await assertFails(addBooking(booking({ part: 'AM' })));
  await assertFails(addBooking(booking({ part: 1 })));
  await assertFails(addBooking(booking({ part: ['am'] })));
  await assertFails(addBooking(booking({ part: '' })));
  await assertFails(addBooking(booking({ part: null })));
});
// B46b: the visitor's opt-in to a text reminder, only true and only with a phone number
test('bookings: smsOptIn true with a phone is accepted', async () => {
  await assertSucceeds(addBooking(booking({ smsOptIn: true })));
  await assertSucceeds(addBooking(booking({ smsOptIn: true, phone: '+1 555 010 0199', part: 'am', repeat: 'weekly' })));
});
test('bookings: smsOptIn false, a string, without a phone or with an empty phone is rejected', async () => {
  await assertFails(addBooking(booking({ smsOptIn: false })));
  await assertFails(addBooking(booking({ smsOptIn: 'true' })));
  await assertFails(addBooking(booking({ smsOptIn: 1 })));
  await assertFails(addBooking(without(booking({ smsOptIn: true }), 'phone')));
  await assertFails(addBooking(booking({ smsOptIn: true, phone: '' })));
  await assertFails(addBooking(booking({ smsOptIn: true, phone: 5550100199 })));
});
test('testimonials: required fields wrong type or empty', async () => {
  await assertFails(addTestimonial(testimonial({ name: 7 })));
  await assertFails(addTestimonial(testimonial({ name: null })));
  await assertFails(addTestimonial(testimonial({ quote: '' })));
  await assertFails(addTestimonial(testimonial({ quote: 7 })));
  await assertFails(addTestimonial(testimonial({ stars: '5' })));
  await assertFails(addTestimonial(testimonial({ stars: null })));
  await assertFails(addTestimonial(testimonial({ stars: -1 })));
  await assertFails(addTestimonial(testimonial({ approved: null })));
  await assertFails(addTestimonial(testimonial({ approved: 'false' })));
  await assertFails(addTestimonial(testimonial({ createdAt: null })));
});
test('testimonials: missing required fields one at a time', async () => {
  for (const k of ['name', 'stars', 'approved', 'createdAt'])
    await assertFails(addTestimonial(without(testimonial(), k)));
});
test('testimonials: stars 1 and 5 and name at the limit are accepted', async () => {
  await assertSucceeds(addTestimonial(testimonial({ stars: 1 })));
  await assertSucceeds(addTestimonial(testimonial({ stars: 5 })));
  await assertSucceeds(addTestimonial(testimonial({ name: 'x'.repeat(100) })));
});

// ── remaining access branches ──
test('admins: an anonymous visitor cannot read an entry', () =>
  assertFails(getDoc(doc(anon(), 'admins/boss'))));
test('config: icalUrl is refused on update and on another doc id', async () => {
  await assertFails(updateDoc(doc(admin(), 'config/settings'), { icalUrl: 'https://example.test/s.ics' }));
  await assertFails(setDoc(doc(admin(), 'config/other'), { icalUrl: 'x' }));
  await assertSucceeds(setDoc(doc(admin(), 'config/other'), { siteName: 'x' }));
  await assertSucceeds(updateDoc(doc(admin(), 'config/settings'), { siteName: 'Y' }));
});
test('config: delete is admin only', async () => {
  await assertFails(deleteDoc(doc(anon(), 'config/settings')));
  await assertFails(deleteDoc(doc(user(), 'config/settings')));
  await assertSucceeds(deleteDoc(doc(admin(), 'config/settings')));
});
test('private: anonymous writes and non-admin deletes fail, admin deletes', async () => {
  await assertFails(setDoc(doc(anon(), 'private/rates'), { a: 1 }));
  await assertFails(deleteDoc(doc(user(), 'private/calendar')));
  await assertSucceeds(deleteDoc(doc(admin(), 'private/calendar')));
});
test('testimonials: a signed-in non-admin cannot read, and anonymous cannot delete', async () => {
  await assertFails(getDoc(doc(user(), 'testimonials/t1')));
  await assertFails(deleteDoc(doc(anon(), 'testimonials/t1')));
});
test('bookings and testimonials: a signed-in non-admin can create but not read back', async () => {
  await assertSucceeds(addDoc(collection(user(), 'bookings'), booking()));
  await assertSucceeds(addDoc(collection(user(), 'testimonials'), testimonial()));
  await assertFails(getDoc(doc(user(), 'bookings/b1')));
});
test('bookings: a visitor cannot overwrite an existing booking', () =>
  assertFails(setDoc(doc(anon(), 'bookings/b1'), booking({ status: 'confirmed' }))));

// ── quotes (B33b) ──
const QID = 'Ab3dEf6hIj9lMn2pQr5t';
const quoteReq = (over = {}) => ({
  name: 'Ada', email: 'ada@example.test', service: 'Garden visit',
  details: 'Two beds', status: 'requested', createdAt: serverTimestamp(), ...over,
});
const putQuote = (db, data, id = QID) => setDoc(doc(db, 'quotes', id), data);
const seedQuote = () => env.withSecurityRulesDisabled((ctx) =>
  setDoc(doc(ctx.firestore(), 'quotes', QID), { name: 'Ada', status: 'requested' }));

test('quotes: a visitor creates a well-formed request, details optional', async () => {
  await assertSucceeds(putQuote(anon(), quoteReq()));
  await assertSucceeds(putQuote(anon(), without(quoteReq(), 'details'), 'Zz3dEf6hIj9lMn2pQr5t'));
});
test('quotes: an extra key or a missing key fails', async () => {
  await assertFails(putQuote(anon(), quoteReq({ phone: '0123' })));
  for (const k of ['name', 'email', 'service', 'status', 'createdAt'])
    await assertFails(putQuote(anon(), without(quoteReq(), k)));
});
test('quotes: a bad email or a too-long field fails', async () => {
  await assertFails(putQuote(anon(), quoteReq({ email: 'not-an-email' })));
  await assertFails(putQuote(anon(), quoteReq({ email: 'a@b.' + 'x'.repeat(200) })));
  await assertFails(putQuote(anon(), quoteReq({ name: 'x'.repeat(101) })));
  await assertFails(putQuote(anon(), quoteReq({ name: '' })));
  await assertFails(putQuote(anon(), quoteReq({ service: 'x'.repeat(101) })));
  await assertFails(putQuote(anon(), quoteReq({ details: 'x'.repeat(2001) })));
  await assertFails(putQuote(anon(), quoteReq({ details: 5 })));
});
test('quotes: a status other than requested, or a createdAt not the request time, fails', async () => {
  for (const status of ['open', 'accepted', 'pending', ''])
    await assertFails(putQuote(anon(), quoteReq({ status })));
  await assertFails(putQuote(anon(), quoteReq({ createdAt: Timestamp.fromDate(new Date('2026-01-01')) })));
});
test('quotes: an id not matching the pattern fails', async () => {
  for (const id of ['short', QID + 'x', 'Ab3dEf6hIj9lMn2pQr5_', 'Ab3dEf6hIj9lMn2pQr5-'])
    await assertFails(putQuote(anon(), quoteReq(), id));
});
test('quotes: a visitor cannot set a price', () =>
  assertFails(putQuote(anon(), quoteReq({ price: '$1' }))));
test('quotes: anyone gets one quote, only the admin lists', async () => {
  await seedQuote();
  await assertSucceeds(getDoc(doc(anon(), 'quotes', QID)));
  await assertFails(getDocs(collection(anon(), 'quotes')));
  await assertFails(getDocs(collection(user(), 'quotes')));
  await assertSucceeds(getDocs(collection(admin(), 'quotes')));
});
test('quotes: a visitor cannot update, overwrite or delete', async () => {
  await seedQuote();
  await assertFails(updateDoc(doc(anon(), 'quotes', QID), { status: 'open', price: '$1' }));
  await assertFails(putQuote(anon(), quoteReq()));
  await assertFails(deleteDoc(doc(anon(), 'quotes', QID)));
  await assertFails(deleteDoc(doc(user(), 'quotes', QID)));
});
test('quotes: the admin creates, updates and deletes', async () => {
  await assertSucceeds(putQuote(admin(), { name: 'Ada', price: '$120', status: 'open' }, 'anyId'));
  await seedQuote();
  await assertSucceeds(updateDoc(doc(admin(), 'quotes', QID), { status: 'open', price: '$120', note: 'x' }));
  await assertSucceeds(deleteDoc(doc(admin(), 'quotes', QID)));
});

// ── accepting a quote (B33c): one batch, a booking plus the quote's accept update ──
const OQ = 'Op3nQu0teAb3dEf6hIj9';
const BK = 'Bk3dEf6hIj9lMn2pQr5t';
const BK2 = 'Bk3dEf6hIj9lMn2pQr5u';
const openQuote = (over = {}) => ({
  name: 'Ada', email: 'ada@example.test', service: 'Garden visit', status: 'open', price: '$120',
  note: 'Bulbs included', createdAt: Timestamp.now(), quotedAt: Timestamp.now(),
  expiresAt: Timestamp.fromMillis(Date.now() + 86400e3), ...over,
});
const seedOpen = (over = {}) => env.withSecurityRulesDisabled((ctx) =>
  setDoc(doc(ctx.firestore(), 'quotes', OQ), openQuote(over)));
const qBooking = (over = {}) => ({
  name: 'Ada', email: 'ada@example.test', service: 'Garden visit', date: '2030-06-14',
  quoteId: OQ, price: '$120', status: 'pending', createdAt: serverTimestamp(), ...over,
});
const qAccept = (over = {}) => ({
  status: 'accepted', acceptedAt: serverTimestamp(), bookingId: BK, acceptedDate: '2030-06-14', ...over,
});
const acceptBatch = (b = {}, q = {}, bid = BK, db = anon()) => {
  const w = writeBatch(db);
  w.set(doc(db, 'bookings', bid), qBooking(b));
  w.update(doc(db, 'quotes', OQ), qAccept(q));
  return w.commit();
};

test('quote accept: the batch passes, with or without a part of the day', async () => {
  await seedOpen();
  await assertSucceeds(acceptBatch({ part: 'am' }));
});
test('quote accept: a second accept fails', async () => {
  await seedOpen();
  await assertSucceeds(acceptBatch());
  await assertFails(acceptBatch({}, { bookingId: BK2 }, BK2));
  // nor a fresh accept update alone that points at the booking the first one made
  await assertFails(updateDoc(doc(anon(), 'quotes', OQ), qAccept()));
});
test('quote accept: an expired quote, or one still a request, fails', async () => {
  await seedOpen({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
  await assertFails(acceptBatch());
  await seedOpen({ status: 'requested' });
  await assertFails(acceptBatch());
});
test('quote accept: a changed price, name, email or service fails', async () => {
  await seedOpen();
  for (const over of [{ price: '$1' }, { name: 'Eve' }, { email: 'eve@example.test' }, { service: 'Hedge' }])
    await assertFails(acceptBatch(over));
});
test('quote accept: a mismatched date or booking id fails', async () => {
  await seedOpen();
  await assertFails(acceptBatch({}, { acceptedDate: '2030-06-15' }));
  await assertFails(acceptBatch({}, { bookingId: BK2 }));
  await assertFails(acceptBatch({}, { acceptedDate: 'soon' }));
});
test('quote accept: extra keys, another status or an old acceptedAt on the quote fail', async () => {
  await seedOpen();
  await assertFails(acceptBatch({}, { note: 'changed' }));
  await assertFails(acceptBatch({}, { expiresAt: Timestamp.fromMillis(Date.now() + 9e9) }));
  await assertFails(acceptBatch({}, { status: 'open' }));
  await assertFails(acceptBatch({}, { acceptedAt: Timestamp.fromDate(new Date('2026-01-01')) }));
});
test('quote accept: the quote update alone, or the booking alone, fails', async () => {
  await seedOpen();
  await assertFails(updateDoc(doc(anon(), 'quotes', OQ), qAccept()));
  await assertFails(setDoc(doc(anon(), 'bookings', BK), qBooking()));
});
test('bookings: a price without a quoteId fails, ordinary bookings still pass', async () => {
  await assertFails(addBooking(booking({ price: '$1' })));
  await assertFails(addBooking(booking({ quoteId: OQ })));
  await assertSucceeds(addBooking(booking()));
});
