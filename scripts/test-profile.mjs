/* Unit tests for js/cloud/profile-model.ts. Run with: npm run test:profile */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProfilePatch, cleanList, isValidBirthDate, isValidUsername, profileCompletion,
  usernameKey, validateRegistration, validateWorkspaceChoice
} from '../js/cloud/profile-model.ts';

const registration = {
  firstName: 'Ann', lastName: 'Lee', username: 'ann.lee', birthDate: '1995-04-03',
  email: 'ann@example.com', password: 'Passw0rd1', confirm: 'Passw0rd1'
};

test('a complete registration has no errors', () => {
  assert.deepEqual(validateRegistration(registration), {});
});
test('every registration field is required', () => {
  assert.deepEqual(Object.keys(validateRegistration({})).sort(),
    ['birthDate', 'email', 'firstName', 'lastName', 'password', 'username']);
});
test('weak or mismatched passwords are rejected', () => {
  assert.ok(validateRegistration({ ...registration, password: 'short1', confirm: 'short1' }).password);
  assert.ok(validateRegistration({ ...registration, password: 'lettersonly', confirm: 'lettersonly' }).password);
  assert.ok(validateRegistration({ ...registration, confirm: 'Different1' }).confirm);
});
test('birth dates must be real, past and plausible', () => {
  const today = new Date(2026, 5, 15);
  assert.equal(isValidBirthDate('2026-06-15', today), true);
  assert.equal(isValidBirthDate('2026-06-16', today), false);
  assert.equal(isValidBirthDate('2001-02-31', today), false);
  assert.equal(isValidBirthDate('1800-01-01', today), false);
  assert.equal(isValidBirthDate('03/04/1995', today), false);
});
test('usernames follow the server pattern and compare without case', () => {
  for (const name of ['ab', 'Ann.Lee', 'a_1-b', '7seas']) assert.equal(isValidUsername(name), true, name);
  for (const name of ['a', '..', '_ann', 'ann lee', 'a/b', 'é1', 'x'.repeat(41)]) assert.equal(isValidUsername(name), false, name);
  assert.equal(usernameKey(' Ann.Lee '), 'ann.lee');
});
test('organizations need a name, individuals do not', () => {
  assert.deepEqual(validateWorkspaceChoice({ accountType: 'individual' }), {});
  assert.ok(validateWorkspaceChoice({ accountType: 'organization' }).organizationName);
  assert.ok(validateWorkspaceChoice({ accountType: 'alien' }).accountType);
});
test('partial saves accept blank optional fields and clean lists', () => {
  const { patch, errors } = buildProfilePatch({ ...registration, city: ' Athens ', interests: ['Hiking', ' hiking', ''], certifications: ['PMP'] });
  assert.deepEqual(errors, {});
  assert.equal(patch.city, 'Athens');
  assert.equal(patch.degree, '');
  assert.equal(patch.displayName, 'Ann Lee');
  assert.deepEqual(patch.interests, ['Hiking']);
  assert.deepEqual(patch.certifications, [{ name: 'PMP' }]);
  assert.equal('email' in patch || 'accountType' in patch || 'password' in patch, false);
});
test('unsafe or oversized pictures are rejected', () => {
  const photo = photoURL => buildProfilePatch({ ...registration, photoURL }).errors.photoURL;
  assert.equal(photo('data:image/jpeg;base64,AAAA'), undefined);
  assert.ok(photo('data:image/svg+xml;base64,AAAA'));
  assert.ok(photo(`data:image/jpeg;base64,${'A'.repeat(60001)}`));
});
test('cleanList caps length', () => {
  assert.equal(cleanList(Array.from({ length: 60 }, (_, i) => `i${i}`), 50).length, 50);
});
test('completion starts with the registration details and reaches 100%', () => {
  const fresh = profileCompletion(registration);
  assert.equal(fresh.percent, 29);
  assert.equal(fresh.complete, false);
  const full = profileCompletion({
    ...registration, gender: 'Prefer not to say', photoURL: 'data:image/jpeg;base64,AAAA', nationality: 'Greek', city: 'Athens',
    professionalTitle: 'Designer', professionalField: 'Design', field: 'Other', skills: [{ name: 'Sales', level: 50 }],
    educationLevel: 'Other', interests: ['Hiking']
  });
  assert.deepEqual([full.percent, full.complete, full.missing], [100, true, []]);
  assert.equal(profileCompletion(null).percent, 0);
});
