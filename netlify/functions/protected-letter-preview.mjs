import opentype from 'opentype.js';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
import { Resvg } from '@resvg/resvg-js';
import { createHash } from 'node:crypto';
import { parseDemoSelection } from '../lib/dispute-review-demo.mjs';
function composeDemoLetter(bureau,items,source){
 const lines=[
 'DEMONSTRATION ONLY — FICTIONAL DATA — NOT FOR MAILING','',
 'Demo Customer','123 Fictional Lane','Example City, NC 00000','',
 'Date: November 14, 2026','To: '+bureau+' — Consumer Dispute Department','',
 'Subject: Request for Reinvestigation of Multiple Disputed Credit Report Entries',
 '',
 'Dear '+bureau+' Dispute Department:',
 '',
 source==='analysis'?'This fictional request identifies potential inconsistencies for review, not established inaccuracies. Under 15 U.S.C. § 1681i(a), I request a reasonable reinvestigation of the specific items whose accuracy or completeness is questioned, with consideration of the supporting information described. Please correct information only if warranted by the investigation.':'I am writing to dispute the accuracy or completeness of the specific items identified below in my fictional consumer report. Under 15 U.S.C. § 1681i(a), I request a reasonable reinvestigation of each identified item and consideration of the supporting information described. Please forward relevant dispute information to the appropriate furnisher(s), as applicable.',
 '',
 'DISPUTED ITEMS ('+items.length+')',''
 ];
 items.forEach((x,i)=>lines.push(
 (i+1)+'. '+x.creditor+' — '+x.account,
 'Disputed issue: '+x.issue,
 'Information appearing on report: '+x.reported+'.',
 'Basis and available evidence: '+x.evidence+'.',
 'Requested action: '+x.request,
 'Reporting consistency observation: '+x.metro,
 ''
 ));
 lines.push(
 'REQUESTED INVESTIGATION AND RESULTS','',
 'Please investigate each item separately, consider the described supporting evidence, and correct or delete information where required by the results of the investigation and applicable law. If an item is verified as accurate and complete, please explain the investigation outcome as required by law. Please provide the written results and any revised consumer report to which I am entitled under 15 U.S.C. § 1681i.',
 '',
 'The reporting consistency observations above are questions for review, not established violations of the Metro 2 reporting standard or the FCRA. No proprietary Metro 2 specification or underlying reporting file has been examined in this demonstration.',
 '',
 'Attachments (fictional; not actually attached): sample report excerpts and account-specific supporting documents.',
 '',
 'Sincerely,','Demo Customer','',
 'DEMO ONLY — NOT FOR SUBMISSION OR MAILING'
 );
 return lines.join('\n');
}


const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function renderPages(letter,logo,reference,stamp){
 const load=weight=>{const bytes=readFileSync(require.resolve('@fontsource/roboto/files/roboto-latin-'+weight+'-normal.woff'));return opentype.parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));};
 const regular=load(400),bold=load(700);
 const draw=(value,x,y,size,color,center=false,heavy=false)=>{
  const font=heavy?bold:regular;
  if(center)x-=font.getAdvanceWidth(value,size)/2;
  const path=font.getPath(value,x,y,size);
  path.fill=color;return path.toSVG(2);
 };
 const lines=letter.split('\n').flatMap(line=>{
  if(!line)return [''];
  const out=[];let row='';
  for(const word of line.split(' ')){const next=row?row+' '+word:word;if(row&&regular.getAdvanceWidth(next,18)>720){out.push(row);row=word;}else row=next;}
  if(row)out.push(row);return out;
 });
 const pages=[];
 for(let offset=0;offset<lines.length;offset+=40){
  const body=lines.slice(offset,offset+40).map((line,i)=>draw(line,60,110+i*24,18,'#172c49')).join('');
  const marks=[200,520,840].map(y=>'<g transform="translate(420 '+y+') rotate(-23)" opacity="0.27"><image xlink:href="'+logo+'" x="-100" y="-125" width="200" height="130"/>'+draw('CREDITPILOT AI',0,30,34,'#164c91',true,true)+draw('PREVIEW ONLY - NOT FOR SUBMISSION',0,58,21,'#164c91',true)+draw(reference+' · '+stamp,0,80,16,'#164c91',true)+'</g>').join('');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="840" height="1140" viewBox="0 0 840 1140"><rect width="840" height="1140" fill="white"/>'+draw('CreditPilot AI | Protected sample',60,45,24,'#0d2d60',false,true)+draw(reference+' · '+stamp,60,72,14,'#536580')+body+marks+draw('© 2026 CreditPilot AI LLC · Fictional preview · Page '+(pages.length+1),60,1110,14,'#536580')+'</svg>';
  pages.push('data:image/png;base64,'+new Resvg(svg,{font:{loadSystemFonts:false}}).render().asPng().toString('base64'));
 }
 return pages;
}
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export default async function(req){
 if(new URL(req.url).hostname!=='development--harmonious-marzipan-a98a6b.netlify.app')return reply({error:'Not found'},404);
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const auth=req.headers.get('authorization');
 if(!auth||!/^Bearer [^\s]+$/.test(auth))return reply({error:'Login required'},401);
 const base=Netlify.env.get('SUPABASE_URL'),key=Netlify.env.get('SUPABASE_ANON_KEY');
 if(!base||!key)return reply({error:'Configuration unavailable'},503);
 let stage='auth';
 try{
 const headers={apikey:key,Authorization:auth,'Content-Type':'application/json'};
 const u=await fetch(base+'/auth/v1/user',{headers,signal:AbortSignal.timeout(8000)});
 if(!u.ok)return reply({error:'Verified login required'},401);
 const user=await u.json();
 if(!user.email_confirmed_at)return reply({error:'Verified login required'},401);
 stage='selection';
 const raw=await req.text();if(raw.length>2048)return reply({error:'Invalid selection'},400);
 let body;try{body=JSON.parse(raw);}catch{return reply({error:'Invalid selection'},400);}
 let selection;
 if(body&&Object.keys(body).length===1&&typeof body.reviewId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.reviewId)){
  // Owner-only RPC returns the immutable fixed selection; never trust client IDs for owner preview.
  const review=await fetch(base+'/rest/v1/rpc/creditpilot_preview_letter_review',{method:'POST',headers,body:JSON.stringify({p_action:'owner_get',p_request_id:body.reviewId}),signal:AbortSignal.timeout(8000)});
  if(!review.ok)return reply({error:'Owner review unavailable'},403);
  const row=await review.json();
  if(row?.id!==body.reviewId||row.template_version!=='protected-v1')return reply({error:'Review unavailable'},403);
  selection=parseDemoSelection(JSON.stringify({source:row.source,reviewed:true,ids:row.selection_ids}));
 }else{
  stage='billing';
  const access=await fetch(base+'/rest/v1/rpc/creditpilot_service_access_get',{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(8000)});
  if(!access.ok)return reply({error:'Access verification unavailable'},503);
  if((await access.json())?.[0]?.allowed!==true)return reply({error:'Service preview access is unavailable'},403);
  stage='selection';selection=parseDemoSelection(raw);
 }
 if(!selection)return reply({error:'Invalid or unreviewed selection'},400);
 const {groups,source}=selection;
 const reference=createHash('sha256').update(String(user.id)).digest('hex').slice(0,12);
 const stamp=new Date().toISOString().slice(0,16).replace('T',' ')+' UTC';
 stage='logo-fetch';
 const asset=await fetch('https://development--harmonious-marzipan-a98a6b.netlify.app/creditpilot-logo.webp',{redirect:'error',signal:AbortSignal.timeout(6000)});
 if(!asset.ok)return reply({error:'Brand asset unavailable'},503);
 const bytes=Buffer.from(await asset.arrayBuffer());if(bytes.length>2000000)return reply({error:'Brand asset too large'},503);
 stage='logo-conversion';
 const logo="data:image/png;base64,"+(await sharp(bytes).resize(300,300,{fit:"inside"}).png().toBuffer()).toString("base64");
 stage='font-resolution';
 require.resolve('@fontsource/roboto/files/roboto-latin-400-normal.woff');
 require.resolve('@fontsource/roboto/files/roboto-latin-700-normal.woff');
 stage='raster-render';
 const letters=Array.from(groups,([bureau,items])=>({bureau,count:items.length,pages:renderPages(composeDemoLetter(bureau,items,source),logo,reference,stamp)}));
 return reply({letters,reference,stamp,source});
 }catch(err){const code=typeof err?.code==='string'&&/^[A-Z0-9_]{1,60}$/.test(err.code)?err.code:'UNCLASSIFIED';console.error('Protected preview failure',JSON.stringify({stage,code}));return reply({error:'Preview unavailable',diagnostic:stage},503);}
}
export const config={path:'/api/protected-letter-preview',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:12}};
