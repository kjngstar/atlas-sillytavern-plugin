import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const entry=readFileSync('tools/map-lab/story-preview.js','utf8');
const {outputFiles:[bundle]}=await build({stdin:{contents:entry,resolveDir:process.cwd()},write:false,bundle:true,format:'iife',target:'es2022'});
const html=readFileSync('tools/map-lab/story-preview.html','utf8');
mkdirSync('artifacts/map-lab',{recursive:true});
writeFileSync('artifacts/map-lab/Atlas-Story-City.html',html.replace('<!--bundle-->',()=>'<script>'+bundle.text.replaceAll('</script','<\\/script')+'</script>'));
