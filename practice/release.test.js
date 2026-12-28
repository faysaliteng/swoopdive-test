'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {decision,check} = require('./release');
test('release requires explicit evidence for every gate',()=>{
  const result=check();
  assert.equal(result.release,false); assert.equal(result.blocked,213);
  const fixture=Object.fromEntries(result.missing.map(k=>[k,true]));
  assert.equal(decision(fixture).release,true);
  for(const key of result.missing) {
    for(const bad of [false,undefined,'yes']) assert.deepEqual(decision({...fixture,[key]:bad}).missing,[key]);
  }
});
