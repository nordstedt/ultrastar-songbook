import {initializeApp} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {getAuth,setPersistence,browserLocalPersistence,signInAnonymously,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {getDatabase,ref,onValue,runTransaction,set,remove} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";
import {active,history,guest,operation,DuplicateRequestError} from "./queue_core.mjs?v=2.0.3";
export async function connect(callbacks){
 const cfg=await fetch("./firebase_config.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("Firebase configuration missing");return r.json()});
 if(!cfg.apiKey||cfg.apiKey.startsWith("REPLACE")||!cfg.databaseURL||!cfg.projectId||!cfg.appId)throw Error("Firebase configuration is not installed");
 const app=initializeApp(cfg),auth=getAuth(app);await setPersistence(auth,browserLocalPersistence);
 await new Promise((resolve,reject)=>{let stop=onAuthStateChanged(auth,()=>{stop();resolve()},reject)});
 const user=auth.currentUser||(await signInAnonymously(auth)).user,db=getDatabase(app),uid=user.uid;
 let connected=false,roomActive=false,roomLoaded=false,guestName="Guest",offset=0,personalName="",personalLoaded=false,roomName="",needsSync=false,syncing=false,syncTask=Promise.resolve();
 let stateRef=null,joined=false;
 const personal=ref(db,"songbookV2/personal/"+uid);
 onValue(ref(db,".info/connected"),s=>{connected=s.val()===true;callbacks.connection(connected,roomActive&&roomLoaded);syncName()});
 onValue(ref(db,".info/serverTimeOffset"),s=>{offset=Number(s.val())||0});
 onValue(personal,s=>{const v=s.val()||{};personalName=typeof v.name==="string"?v.name:"";personalLoaded=true;syncName();callbacks.personal({name:typeof v.name==="string"?v.name:"",favorites:Object.keys(v.favorites||{}).filter(k=>v.favorites[k]===true),guestName})},e=>callbacks.error("Favorites unavailable: "+e.message));
 const room=new URLSearchParams(location.hash.slice(1)).get("party")||"";
 async function syncName(){
   if(syncing||!stateRef||!connected||!roomLoaded||!personalLoaded)return;
   const singer=personalName||guestName;
   if(roomName===singer&&!needsSync)return;
   syncing=true;
   syncTask=(async()=>{try{const result=await runTransaction(stateRef,current=>current?operation(current,{kind:"rename",uid,singer},0):undefined,{applyLocally:false});
     if(!result.committed)throw Error("Singer update not committed");
     roomName=result.snapshot.val().singerNames?.[uid]||"";
   }catch(e){callbacks.error("Queue name not synchronized: "+e.message)}
   finally{syncing=false;if((personalName||guestName)!==singer)syncName()}})();
   return syncTask;
 }
 if(/^[A-Za-z0-9_-]{32}$/.test(room)){
   stateRef=ref(db,"songbookV2/parties/"+room+"/state");
   onValue(stateRef,s=>{
      const v=s.val()||{};roomActive=true;roomLoaded=Boolean(v.guests?.[uid]);
      if(v.guests?.[uid])guestName="Guest "+v.guests[uid];
      roomName=v.singerNames?.[uid]||"";needsSync=active(v).some(q=>q.ownerUid===uid&&q.singer!==(personalName||guestName));syncName();
      callbacks.guest(guestName);callbacks.queue({queue:active(v),history:history(v),notice:v.monitor||"Waiting for UltraStar bridge."});callbacks.connection(connected,roomLoaded);
      if(!joined){joined=true;runTransaction(stateRef,current=>current?guest(current,uid):undefined,{applyLocally:false}).catch(e=>{joined=false;callbacks.error("Unable to join party: "+e.message)})}
   },()=>{roomActive=false;roomLoaded=false;callbacks.connection(connected,false);callbacks.error("Party unavailable or closed.")});
 }else callbacks.connection(connected,false);
 return {
   canQueue:()=>connected&&roomActive&&roomLoaded,
   owns:q=>q.ownerUid===uid,
   async queue(op){if(!stateRef||!connected||!roomActive||!roomLoaded)throw Error("Party is offline or not joined");
     const now=Date.now()+offset;
     let duplicate=false;
     const result=await runTransaction(stateRef,current=>{
       duplicate=false;
       if(!current)return;
       try{return operation(current,{...op,uid},now)}
       catch(e){if(e instanceof DuplicateRequestError){duplicate=true;return undefined}throw e}
     },{applyLocally:false});
     if(!result.committed){if(duplicate)throw new DuplicateRequestError();throw Error("Request not committed")}
     return true
   },
   async name(name){
     if(!connected)throw Error("Offline");
     if(typeof name!=="string"||name.length>40)throw Error("Invalid singer name");
     if(name)await set(ref(db,"songbookV2/personal/"+uid+"/name"),name);else await remove(ref(db,"songbookV2/personal/"+uid+"/name"));
     personalName=name;
     await syncTask;
     if(stateRef&&roomActive&&roomLoaded){
       const result=await runTransaction(stateRef,current=>current?operation(current,{kind:"rename",uid,singer:name||guestName},0):undefined,{applyLocally:false});
       if(!result.committed)throw Error("Profile saved, but queue update not committed; retry");
     }
   },
   async favorite(songId,want){if(!connected)throw Error("Offline");const f=ref(db,"songbookV2/personal/"+uid+"/favorites/"+songId);if(want)await set(f,true);else await remove(f)}
 }
}
