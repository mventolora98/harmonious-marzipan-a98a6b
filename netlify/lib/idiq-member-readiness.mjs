// Server-only development candidate; deliberately not imported by a deployed handler.
// An approved account-binding adapter and live authorization review are prerequisites.
// It probes only an existing report; does not retain/return report contents, order, refresh or enroll.
const BASE = Object.freeze({
  stage: 'https://api-stage.identityiq.com/pif-service/v1',
  production: 'https://api.identityiq.com/pif-service/v1',
});
const memberPattern = /^[A-Za-z0-9_-]{1,80}$/;
const userPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nonempty = (x, max=128) => typeof x === 'string' && x.length > 0 && x.length <= max && x.trim() === x && !/[\s\x00-\x1f\x7f]/.test(x);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
class Failure extends Error {}
const fail = code => { throw new Failure(code); };
const rejected = d => d.Success === false || d.success === false ||
  Object.hasOwn(d, 'Error') || Object.hasOwn(d, 'error');
async function json(response, limit, allowWrapped=false) {
  if (!response.body || Number(response.headers.get('content-length')) > limit) fail('unexpected_response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let len=0, result='';
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      len += value.byteLength;
      if (len > limit) { await reader.cancel().catch(()=>{}); fail('unexpected_response'); }
      result += decoder.decode(value, {stream:true});
    }
    result += decoder.decode();
    let data=JSON.parse(result);
    if (allowWrapped && typeof data==='string') data=JSON.parse(data);
    if (!object(data) || rejected(data)) fail('unexpected_response');
    return data;
  } catch (e) {
    if (e instanceof Failure) throw e;
    fail('unexpected_response');
  } finally { reader.releaseLock(); }
}
function token(data) {
  if (!nonempty(data.AccessToken,16384) || !Number.isSafeInteger(data.ExpiresIn) ||
      data.ExpiresIn < 1 || data.ExpiresIn > 86400) fail('unexpected_response');
  return data.AccessToken;
}
const same = (a,b) => a.userId === b.userId && a.environment === b.environment &&
  a.partnerId === b.partnerId && a.effortCode === b.effortCode &&
  a.membershipNo === b.membershipNo && a.bindingVersion === b.bindingVersion;

// resolveAuthorizedLink must verify the authenticated session and an authoritative,
// provider-approved link for its exact account and intended purpose, from server storage.
// It returns null on revocation or unavailable proof. Never build this record from a
// browser-provided member number, email, preview flag, or mere successful partner login.
// Consent and bureau verification are enforced by the provider at report access.
// There is no local consent checkbox/override. Access is rechecked before each step.
export function createMemberReadinessProbe({environment, partnerId, partnerSecret, effortCode,
  resolveAuthorizedLink, request}) {
  if (!Object.hasOwn(BASE,environment) || !nonempty(partnerId) || !nonempty(partnerSecret,2048) ||
      !nonempty(effortCode) || typeof resolveAuthorizedLink !== 'function' ||
      typeof request !== 'function') throw Error('invalid_configuration');
  const base=BASE[environment];
  return async function probe({verifiedActorId}={}) {
    if (typeof verifiedActorId!=='string' || !userPattern.test(verifiedActorId)) return {code:'login_required'};
    // The actor must come from server-validated auth, not request JSON.
    const overall=AbortSignal.timeout(24000);
    async function lookup() {
      let d;
      try { d=await resolveAuthorizedLink({verifiedActorId,environment,purpose:'existing_report_probe',signal:overall}); }
      catch { fail('authorization_unavailable'); }
      if (!object(d) || d.userId!==verifiedActorId || d.environment!==environment ||
          d.partnerId!==partnerId || d.effortCode!==effortCode || d.state!=='authorized' ||
          typeof d.membershipNo!=='string' || !memberPattern.test(d.membershipNo) ||
          !nonempty(d.bindingVersion)) fail('link_not_authorized');
      return {userId:d.userId,environment:d.environment,partnerId:d.partnerId,effortCode:d.effortCode,
        membershipNo:d.membershipNo,bindingVersion:d.bindingVersion};
    }
    async function provider(path, auth, body, limit=65536, wrapped=false) {
      // No dynamic endpoint, automatic retry, or redirect. Never log provider payloads.
      const response = await request(base+path, {
        method:body===undefined?'GET':'POST', redirect:'error', cache:'no-store',
        signal:AbortSignal.any([overall,AbortSignal.timeout(6000)]),
        headers:{Accept:'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),
          ...(body===undefined?{}:{'Content-Type':'application/json'})},
        ...(body===undefined?{}:{body:JSON.stringify(body)}),
      });
      if (response.status===401 || response.status===403) fail(path==='/partner-token'?'partner_rejected':'provider_access_denied');
      if (response.status===429) fail('provider_rate_limited');
      if (response.status===404 && path==='/credit-report') fail('report_unavailable');
      if (response.status!==200) fail('provider_unavailable');
      return json(response,limit,wrapped);
    }
    try {
      const link=await lookup();
      const recheck=async()=>{ if(!same(link,await lookup())) fail('link_not_authorized'); };
      const pt=token(await provider('/partner-token',null,{PartnerId:partnerId,PartnerSecret:partnerSecret}));
      await recheck();
      const mt=token(await provider('/member-token',pt,{MembershipNo:link.membershipNo}));
      await recheck();
      const status=await provider('/enrollment/member-status',mt);
      if (status.MembershipNo!==link.membershipNo || status.EffortCode!==effortCode) fail('member_status_unverified');
      if (status.CurrentStatus!=='Active') fail('member_not_active');
      await recheck();
      const md=await provider('/credit-report/metadata',mt);
      if (!Object.hasOwn(md,'ReportId')) fail('unexpected_response');
      if (md.ReportId===null || md.ReportId==='') { await recheck(); return {code:'no_report_on_file'}; }
      if (!nonempty(md.ReportId)) fail('unexpected_response');
      await recheck();
      // Section 5 read-only endpoint; provider gates on active ShareView and bureau verification.
      const report=await provider('/credit-report',mt,undefined,4*1024*1024,true);
      if (!Object.keys(report).length) fail('unexpected_response');
      await recheck();
      // Only a bounded, parsed nonempty JSON object was observed; no schema/AI validation.
      return {code:'existing_report_json_received',bureau:'TransUnion'};
    } catch(e) {
      return {code:e instanceof Failure?e.message:'probe_unavailable'};
    }
  };
}
