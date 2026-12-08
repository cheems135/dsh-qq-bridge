import {readFile,stat} from 'node:fs/promises';
import {decode,isSilk} from './vendor/silk-wasm/index.mjs';

// QQ stores integer seconds, but file size is unrelated to duration for VBR SILK.
// Decode actual packets: packets may contain more than one 20 ms frame.
export async function readSilkDurationSeconds(file){
 const size=(await stat(file)).size;
 if(size<=10||size>24*1024*1024)throw Error('SILK voice size is invalid');
 const bytes=await readFile(file);
 if(!isSilk(bytes))throw Error('Expected SILK voice data');
 const {data}=await decode(bytes,24000);
 if(!data.length||data.length%2)throw Error('SILK voice could not be decoded');
 return Math.max(1,Math.round(data.length/48000));
}
