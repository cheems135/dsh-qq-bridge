// DSH's patch `name` is an assertion, not a rename. Only migrate the known
// local-file identity when the caller has verified that the installed package
// resolves to that same directory. Preserve all unrelated overrides.
export function upgradeBridgeProfile(patches,{entryId='im-bridge',packageName='dsh-im-bridge',legacyEntryURL,dataDir}){
 if(!Array.isArray(patches)||!legacyEntryURL||!dataDir)throw Error('Profile migration requires patches, the verified legacy entry and existing data directory');
 const next=structuredClone(patches);let changed=false;
 for(const patch of next){
  if(patch.id!==entryId||patch.name!==legacyEntryURL)continue;
  patch.name=packageName;patch.config={...patch.config};
  if(!patch.config.dataDir)patch.config.dataDir=dataDir;
  changed=true;
 }
 return {patches:next,changed};
}
