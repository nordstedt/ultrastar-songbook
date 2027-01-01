export function clone(s){return structuredClone(s||{})}
export function active(s){return Object.values(s?.requests||{}).filter(q=>q.status==="queued"||q.status==="playing").sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id))}
export function history(s){return Object.values(s?.requests||{}).filter(q=>q.status==="performed").sort((a,b)=>b.performedAt-a.performedAt||a.id.localeCompare(b.id))}
export function guest(s,uid){let n=clone(s);n.guests=n.guests||{};if(!n.guests[uid]){n.guestSequence=(n.guestSequence||0)+1;n.guests[uid]=n.guestSequence}return n}
export class DuplicateRequestError extends Error {
 constructor(){super("You already have this song in your queue.");this.name="DuplicateRequestError"}
}
function hasDuplicate(queue,uid,songId,exceptId){
 return Boolean(uid)&&queue.some(q=>q.ownerUid===uid&&q.songId===songId&&q.id!==exceptId)
}
export function operation(s,op,now){
 let n=clone(s);n.requests=n.requests||{};let r=n.requests,q=r[op.id],queue=active(n),index=queue.findIndex(x=>x.id===op.id);
 if(op.kind==="rename"){
   if(!op.uid||typeof op.singer!=="string"||!op.singer.trim()||op.singer.length>40)throw Error("Invalid singer name");
   n.singerNames=n.singerNames||{};n.singerNames[op.uid]=op.singer;
   for(const q of queue)if(q.ownerUid===op.uid)q.singer=op.singer;
 }else if(op.kind==="add"){
   if(q)return n;
   if(queue.length>=300)throw Error("Queue is full");
   if(!op.uid||!op.song||!op.singer||op.singer.length>40)throw Error("Invalid request");
   if(hasDuplicate(queue,op.uid,op.song.id,op.id))throw new DuplicateRequestError();
   r[op.id]={id:op.id,songId:op.song.id,artist:op.song.artist,title:op.song.title,ownerUid:op.uid,singer:n.singerNames?.[op.uid]||op.singer,addedAt:now,position:queue.length?queue[queue.length-1].position+1:0,status:"queued"};
 }else if(op.kind==="undo"){
   if(!q||!["performed","cancelled"].includes(q.status)||now-q.removedAt>30000||now<q.removedAt)throw Error("Undo expired or request changed");
   if(hasDuplicate(queue,q.ownerUid,q.songId,q.id))throw new DuplicateRequestError();
   q.status="queued";delete q.removedAt;delete q.performedAt;delete q.method;
 }else if(op.kind==="cancel-add"){
   if(!q||q.status!=="queued")throw Error("Request already changed");
   q.status="cancelled";q.removedAt=now;q.method="cancelled";
 }else{
   if(index<0)throw Error("Request already changed");
   if(op.kind==="move"){
     let i=index+op.delta;
     if(![-1,1].includes(op.delta))throw Error("Invalid move");
     if(i>=0&&i<queue.length){[queue[index],queue[i]]=[queue[i],queue[index]];queue.forEach((x,j)=>r[x.id].position=j)}
   }else if(op.kind==="reorder"){
     let i=queue.findIndex(x=>x.id===op.target);if(i<0)throw Error("Target changed");
     queue.splice(i,0,queue.splice(index,1)[0]);queue.forEach((x,j)=>r[x.id].position=j);
   }else if(op.kind==="start"){
     queue.forEach(x=>r[x.id].status=x.id===op.id?"playing":"queued");
   }else if(op.kind==="done"||op.kind==="remove"){
     q.status=op.kind==="done"?"performed":"cancelled";q.removedAt=now;q.method=op.kind==="done"?"manual":"cancelled";
     if(op.kind==="done")q.performedAt=now;
   }else throw Error("Unknown queue operation");
 }
 return n
}
