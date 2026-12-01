import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildPlatformBundle,bundleFileAllowed} from '../tools/build-platform-bundle.mjs';

test('bundle follows directory, wildcard and exclusion rules in the release file list',()=>{
  const rules=['tools/**','ui','test/*.test.js','!tools/**/__pycache__/**','!tools/bench-*.json'];
  for(const file of ['ui/home.js','ui/nested/view.css','test/media.test.js','tools/run.py'])assert(bundleFileAllowed(file,rules),file);
  for(const file of ['test/helper/private.json','tools/bench-local.json','tools/__pycache__/run.pyc','tools/sub/__pycache__/run.pyc'])assert(!bundleFileAllowed(file,rules),file);
});

test('desktop and mobile bundles agree across manifest, loader, settings, patch and hashes',t=>{
  const root=fileURLToPath(new URL('../../',import.meta.url));
  const temp=fs.mkdtempSync(path.join(root,'platform-bundle-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  for(const platform of ['desktop','mobile']){
    const out=path.join(temp,platform),result=buildPlatformBundle(platform,out);
    const pkg=JSON.parse(fs.readFileSync(path.join(out,'package.json'),'utf8'));
    const id=platform==='desktop'?'im-bridge':'im-bridge-mobile';assert.equal(pkg.name,'dsh-'+id);
    const patch=fs.readFileSync(path.join(out,'cordis.patch.yml'),'utf8');assert(patch.includes('id: '+id));assert(patch.includes('name: '+pkg.name));
    assert(patch.includes('dataDir: ./.dsh/'+id));
    let entry,section;
    vm.runInNewContext(fs.readFileSync(path.join(out,'client.js'),'utf8'),{window:{__ModuleLoader__:{load:value=>entry=value}}});
    assert.equal(entry.id,pkg.name);
    entry.factory(()=>({createElement:()=>{}})).apply({slots:{inject:(_key,run)=>run(),register:value=>section=value}});
    assert.equal(section.id,id);
    const source=fs.readFileSync(path.join(out,'index.js'),'utf8');
    assert.match(source,/export const name = JSON.parse\(readFileSync\(new URL\('\.\/package.json'/);
    const manifest=JSON.parse(fs.readFileSync(path.join(out,'bundle-manifest.json'),'utf8'));
    assert.equal(manifest.platform,platform);assert.equal(result.files,Object.keys(manifest.files).length);
    for(const [file,hash]of Object.entries(manifest.files))assert.equal(createHash('sha256').update(fs.readFileSync(path.join(out,file))).digest('hex'),hash,file);
    assert(!Object.keys(manifest.files).some(p=>/\.local\.json$|media-runtime-local|settings.json$|review-reproduce/.test(p)));
    for(const file of ['agency-observation.js','interaction-continuity.js','project-loop.js','relationship-rhythm.js','assets/recent-memes.json','media-runtime-config.js','test/schedule-resume-window.test.js','ui/console-controller.js'])assert(manifest.files[file],file);
    assert.throws(()=>buildPlatformBundle(platform,out),/不是空目录/);
  }
});
