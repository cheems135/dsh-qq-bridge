import test from 'node:test';
import assert from 'node:assert/strict';
import {upgradeBridgeProfile} from '../tools/profile-upgrade.mjs';
const options={legacyEntryURL:'file:///D:/plugins/bridge/index.js',dataDir:'D:/data/bridge'};
test('legacy entry assertion is migrated without losing accounts and settings',()=>{
 const original=[{id:'other',config:{value:1}},{id:'im-bridge',name:options.legacyEntryURL,disabled:false,config:{accessToken:'fixture',allowUsers:['1000']}}];
 const {patches,changed}=upgradeBridgeProfile(original,options);
 assert.equal(changed,true);assert.deepEqual(patches[0],original[0]);
 assert.equal(patches[1].name,'dsh-im-bridge');assert.equal(patches[1].config.dataDir,options.dataDir);
 assert.equal(patches[1].config.accessToken,'fixture');assert.deepEqual(patches[1].config.allowUsers,['1000']);
 assert.equal(original[1].config.dataDir,undefined);
 assert.equal(upgradeBridgeProfile(patches,options).changed,false);
});
test('custom paths and different plugin identities are not guessed or overwritten',()=>{
 const patches=[{id:'im-bridge',name:options.legacyEntryURL,config:{dataDir:'E:/custom'}},{id:'unrelated',name:options.legacyEntryURL},{id:'im-bridge',name:'another-package'}];
 const result=upgradeBridgeProfile(patches,options).patches;
 assert.equal(result[0].config.dataDir,'E:/custom');assert.deepEqual(result.slice(1),patches.slice(1));
});
