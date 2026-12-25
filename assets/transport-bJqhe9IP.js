var e=new TextEncoder;new TextDecoder;var t=/\r\n|\r|\n/g;e.encode(`\r
\r
`);var n=e=>e.replace(t,`%0D%0A`).replaceAll(`"`,`%22`);async function r(r){let i=[...r.entries()],a=`----adjugo${Array.from(crypto.getRandomValues(new Uint8Array(16)),e=>e.toString(16).padStart(2,`0`)).join(``)}`,o=[];for(let[r,s]of i){let i=`--${a}\r
Content-Disposition: form-data; name="${n(r)}"`;typeof s==`string`?o.push(e.encode(`${i}\r
\r
${s.replace(t,`\r
`)}\r
`)):o.push(e.encode(`${i}; filename="${n(s.name)}"\r
Content-Type: ${s.type||`application/octet-stream`}\r
\r
`),new Uint8Array(await s.arrayBuffer()),e.encode(`\r
`))}o.push(e.encode(`--${a}--\r
`));let s=new Uint8Array(o.reduce((e,t)=>e+t.length,0)),c=0;for(let e of o)s.set(e,c),c+=e.length;return{type:`multipart/form-data; boundary=${a}`,bytes:s}}function i(e){return new Promise((t,n)=>{let i=new Map,a=0,o;if(typeof SharedWorker<`u`){let e=new SharedWorker(new URL(new URL(`worker-CG1P3Es4.js`,import.meta.url).href,``+import.meta.url),{type:`module`,name:`adjugo`});e.onerror=e=>n(Error(e.message||`Le moteur local n’a pas pu démarrer.`)),o=e.port}else{let e=new Worker(new URL(new URL(`worker-CG1P3Es4.js`,import.meta.url).href,``+import.meta.url),{type:`module`,name:`adjugo`});e.onerror=e=>n(Error(e.message||`Le moteur local n’a pas pu démarrer.`)),o=e}let s=(e,t)=>o.postMessage(e,t),c=(e,t)=>new Promise(n=>{let r=++a;i.set(r,n),s(e(r),t)});o.onmessage=({data:a})=>{a.t===`progression`?e(a.percent,a.step):a.t===`panne`?n(Object.assign(Error(a.message),{busy:a.occupee})):a.t===`reponse`?(i.get(a.id)?.(a),i.delete(a.id)):t({async fetch(e,t){let n=t.body instanceof FormData?await r(t.body):null,i=new URL(e,`http://adjugo.local`).href,a=new Request(i,{method:t.method,headers:n?{...t.headers,"content-type":n.type}:t.headers,body:t.method===`GET`?void 0:n?.bytes??t.body??void 0}),o=t.method===`GET`?null:await a.arrayBuffer(),s=await c(e=>({t:`appel`,id:e,method:t.method,url:i,headers:[...a.headers],body:o}),o?[o]:[]);return new Response(s.body,{status:s.status,headers:s.headers})},async wipe(){if((await c(e=>({t:`effacer`,id:e}))).status>=400)throw Error(`Les données locales n’ont pas pu être effacées.`)}})}})}export{i as connect};