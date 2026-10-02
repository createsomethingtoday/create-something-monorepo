/** Dev-only in-memory MCP host; fixture data never leaves this browser. */
export const PCN_PREVIEW_HOST = String.raw`
const frame = document.querySelector('iframe');
const video = {id:'fixture-lesson',title:'Design a bounded learning workflow',series:'PCN Foundations',description:'A synthetic lesson for interface acceptance. No private course material.',duration:120};
let lesson = {outcome:'Describe a useful learning workflow and its access boundaries.',prerequisites:'None.',tools:'Synthetic fixture only.',transcript:'A learning workflow lets members find authorized lessons, ask questions from reviewed material, and resume saved activity. A watched mark does not prove mastery.',practice:'Sketch a workflow and list the records its owner retains.',release_id:null};
let progress = {position:24,watched_at:null,practice_started_at:null};
let path = {id:'fixture-path',title:'Foundations in order',outcome:'Build a bounded workflow.',prerequisites:'None.',estimated_minutes:20,lesson_ids:[video.id],lessons:[video],visibility:'published',revision:1,isOwner:true};
let revision=0, drafts={};
window.addEventListener('message', event=>{
 if(event.source!==frame.contentWindow || event.data?.jsonrpc!=='2.0')return;
 const message=event.data;if(message.id===undefined)return;
 let result={};
 if(message.method==='ui/initialize')result={protocolVersion:'2026-01-26',hostInfo:{name:'Synthetic fixture',version:'1'},hostCapabilities:{},hostContext:{availableDisplayModes:['inline','fullscreen']}};
 if(message.method==='tools/call'){
  const name=message.params.name,args=message.params.arguments;
  let value={};
  if(name==='pcn_browse')value={videos:[video],isOwner:true};
  else if(name==='pcn_resume')value={lessons:[{...video,...progress}]};
  else if(name==='pcn_paths')value=args.id?path:{paths:[path]};
  else if(name==='pcn_lesson')value={video,lesson,progress,revision,isOwner:true,context:{timestamped:false,transcriptFormat:'plain'}};
  else if(name==='pcn_progress'){if(args.action==='position')progress.position=args.position;if(args.action==='watched')progress.watched_at=args.watched?'fixture-date':null;if(args.action==='practice')progress.practice_started_at='fixture-date';value={progress};}
  else if(name==='pcn_playback'){result={isError:true,content:[{type:'text',text:'Fixture video unavailable. Real protected playback requires provider acceptance.'}]};}
  else if(name==='pcn_prepare_draft'){const d={id:'fixture-draft-'+Object.keys(drafts).length,kind:args.kind,target_id:args.target_id,base_revision:args.base_revision,payload:args.payload,status:'prepared'};drafts[d.id]=d;value={draft:d};result._meta={approval_token:'synthetic-token'};}
  else if(name==='pcn_approve_draft'){const d=drafts[args.id];if(d.kind==='lesson'){lesson=d.payload;revision++;}else{path={...path,...d.payload,revision:path.revision+1};}d.status='approved';value={draft:d};}
  else if(name==='pcn_cancel_draft'){drafts[args.id].status='canceled';value={draft:drafts[args.id]};}
  if(!result.isError)result={...result,structuredContent:value};
 }
 if(message.method==='ui/message')document.querySelector('aside').textContent='Synthetic conversation message: '+message.params.content[0].text;
 frame.contentWindow.postMessage({jsonrpc:'2.0',id:message.id,result},'*');
});`;
