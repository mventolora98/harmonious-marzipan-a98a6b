// Reserved staging callback route. Never accepts provider data while signature/correlation
// specification is unknown. No env flag can activate this version; implementation required.
const host='development--harmonious-marzipan-a98a6b.netlify.app';
const reply=(status,code,extra={})=>new Response(JSON.stringify({code,...extra}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex,nofollow'}});
export default async function handler(req,context){
 const url=new URL(req.url);
 if(url.protocol!=='https:'||url.hostname!==host||context?.deploy?.context!=='branch-deploy')return reply(404,'not_available');
 if(url.search)return reply(400,'invalid_request');
 if(req.method==='GET')return reply(200,'awaiting_provider_webhook_contract',{acceptsEvents:false});
 if(req.method==='POST')return reply(503,'webhook_not_enabled');
 return reply(405,'method_not_allowed');
}
export const config={path:'/api/idiq-stage-enrollment-webhook',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:10}};
