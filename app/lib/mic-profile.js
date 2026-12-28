'use strict';
// Silero thresholds are probabilities. The look-back and partial interval are in milliseconds.
// The renderer requests echo cancellation independently from the playback capture stream.
const profiles = {
  balanced: { threshold: 0.5, preRoll: 300, partialMs: 300 },
  soft: { threshold: 0.38, preRoll: 480, partialMs: 320 },
  noisy: { threshold: 0.65, preRoll: 320, partialMs: 400 },
  headset: { threshold: 0.5, preRoll: 260, partialMs: 240 },
};
function micProfile(name) {
  return { ...(Object.hasOwn(profiles, name) ? profiles[name] : profiles.balanced) };
}
module.exports = { micProfile };
