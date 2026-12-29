// Isolated synthetic library and stub API. Uses real Chromium drag events.
const assert=require("node:assert/strict");
const {chromium}=require("playwright-core");
const fs=require("node:fs");
(async()=>{
 const chrome=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome',headless:true});
 try{
 const p=await chrome.newPage({viewport:{width:960,height:600}});
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 await p.setContent('<style>body{display:flex;gap:30px}section{width:200px;height:520px}button,article{width:190px;height:50px;display:block;margin-bottom:4px}.preview-hidden{display:none}</style><section class="collection_1st_card_list"></section><section><div class="collection_group_list"></div></section><section class="collection_2nd_card_grid"></section>');
 await p.addScriptTag({content:`
 const calls=[];
 function group(folder_path){return {folder_path,folder_role:"collection_group",title:folder_path}}
 const library_state={collections:[{name:"A",path:"collection/a",posts:[group("collection/a/G1"),group("collection/a/G2"),{folder_path:"collection/a/G1/i",title:"item"}]},{name:"B",path:"collection/b",posts:[group("collection/b/G3")]}],apiReady:true,selectedCollectionPath:"collection/a",selectedCollectionGroupPath:"collection/a/G1",selectedItems:new Set()};
 function sortedCollections(){return library_state.collections} function readableName(s){return s}
 function qApi(endpoint,payload){calls.push({endpoint,payload});return {}}
 function applyLibrarySnapshot(){}function collectionSortModeFor(){}function replaceCurrentBrowserHistoryState(){}function toast(){}
 function showErrorPanel(_,s){throw Error(s)}
 function emptyLibraryNode(){return document.createElement("div")} function bindVirtualCardListScroll(){}function replaceCardListChildren(grid,slots){grid.replaceChildren(...slots.map(e=>e.createCard()))}
 `+fs.readFileSync(require('node:path').resolve(__dirname,'../common/app/web/scripts/collection_render.js'),'utf8')+'\nrenderCollectionFolders();'});
 async function point(css,frac=.5){
  const box=await p.locator(css).first().boundingBox({timeout:1500});
  await p.mouse.move(box.x+box.width/2,box.y+box.height*frac,{steps:10});
 }
 async function drag(from,to,edge=.5,hover=false){
  await point(from);await p.mouse.down();await p.mouse.move(444,200,{steps:10});
  if(hover){await point('[data-collection-path="collection/b"]');await p.waitForSelector('.collection_group_preview',{timeout:1800})}
  if (hover) {
    const styles = require('node:path').resolve(__dirname, '../common/app/web/styles');
    const css = await p.addStyleTag({content: ['base.css', 'collection.css']
      .map(name => fs.readFileSync(require('node:path').join(styles, name), 'utf8')).join('\n')});
    const typography = await p.evaluate(() => ['.preview-hidden', '.collection_group_preview'].map(selector => {
      const title = document.querySelector(selector + ' .collection_1st_card .collection_folder_copy strong');
      const style = getComputedStyle(title);
      return [style.fontFamily, style.fontSize, style.fontWeight, style.textAlign, style.lineHeight];
    }));
    assert.deepEqual(typography[1], typography[0]);
    await css.evaluate(node => node.remove());
  }
  await point(to,edge);await p.mouse.up();
 }
 const group=n=>'[data-group-path$="/G'+n+'"]';
 const item='article';
 await drag(group(2),group(1),.08);
 assert.equal((await p.evaluate(()=>calls.at(-1))).payload.posts[0].path,'collection/a/G2');
 await drag(item,group(2));
 assert.equal((await p.evaluate(()=>calls.at(-1))).payload.target_parent_path,'collection/a/G2');
 async function reset(){await p.evaluate(()=>{library_state.selectedCollectionPath="collection/a";library_state.selectedCollectionGroupPath="collection/a/G1";renderCollectionFolders()})}
 await reset();await drag(item,group(3),.5,true);
 assert.equal((await p.evaluate(()=>calls.at(-1))).payload.target_parent_path,'collection/b/G3');
 await reset();await drag(group(1),group(2));
 assert.equal((await p.evaluate(()=>calls.at(-1))).payload.post_path,'collection/a/G1');
 await reset();await drag(group(2),group(3),.5,true);
 assert.equal((await p.evaluate(()=>calls.at(-1))).payload.target_parent_path,'collection/b/G3');
 await reset();await drag(item,'[data-collection-path="collection/a"]');
 assert.equal((await p.evaluate(()=>calls.at(-1))).payload.target_parent_path,'');
 await reset();
 await p.evaluate(()=>{library_state.selectedCollectionGroupPath="collection/a/G2";renderCollectionFolders()});
 await drag(group(1),'.collection_2nd_card_grid',.1);
 assert.equal((await p.evaluate(()=>calls.at(-1))).payload.target_parent_path,'collection/a/G2');
 assert.equal(await p.evaluate(()=>calls.length),7);
 assert.deepEqual(errors,[]);
 console.log('7 drag tests passed')
 }catch(err){console.error(err);process.exitCode=1}finally{await chrome.close()}
})()
