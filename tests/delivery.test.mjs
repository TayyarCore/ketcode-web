import test from 'node:test';
import assert from 'node:assert/strict';
import {progress} from '../public/progress.mjs';
test('progress tracks completed steps only',()=>{
  assert.equal(progress([]),0);
  assert.equal(progress([{done:false}]),0);
  assert.equal(progress([{done:true},{done:false},{done:false}]),33);
  assert.equal(progress([{done:true}]),100);
});
