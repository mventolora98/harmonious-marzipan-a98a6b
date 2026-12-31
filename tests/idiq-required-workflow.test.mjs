import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const js=html.split('<script type="module">')[1].split('</script>')[0];
const cards=[...html.matchAll(/<div class="onboard-partner">(?:<span[^>]*>[^<]*<\/span>)?<h3>IdentityIQ membership — required for planned live services<\/h3>([\s\S]*?)<p class="onboard-disclosure">([\s\S]*?)<\/p>/g)];
test('each promotional card states the live membership requirement and free-preview exception',()=>{
 assert.equal(cards.length,4);
 for(const m of cards){
  assert.match(m[1],/requires an active IdentityIQ membership and authorized credit report access/);
  assert.match(m[1],/No membership or purchase is required for this free development preview/);
  assert.match(m[1],/Live services are not available yet/);
  assert.match(m[1],/rel="sponsored noopener noreferrer"/);
  assert.match(m[2],/may receive compensation/);
  assert.match(m[2],/Membership verification and your report-sharing authorization/);
  assert.match(m[2],/integration and service approval are pending/);
 }
});
test('customer sees the requirement above the long service roadmap; no duplicate setup card',()=>{
 const a=html.indexOf('id="customerIdentityIQSetup"'),b=html.indexOf('aria-labelledby="enrollmentPreviewTitle"');
 assert.ok(a>html.indexOf('data-section="overview"')&&a<b);
 assert.equal(html.match(/id="customerIdentityIQSetup"/g).length,1);
 assert.match(html.slice(a,b),/data-onboarding-preview/);
 assert.match(html.slice(a,b),/Live setup requirement · not connected/);
 assert.match(html.slice(a,b),/Do not purchase a duplicate subscription/);
});
test('planned live checkpoint needs verified membership, authorization and a report, not a promo click',()=>{
 assert.match(html,/Connect IdentityIQ \(required for planned live services\)/);
 assert.match(html,/active IdentityIQ membership must be verified, you must authorize report sharing, and an authorized report must be available/);
 assert.doesNotMatch(html,/Optional: enroll with IdentityIQ|IdentityIQ remains optional|an automatic integration is optional/);
});
test('current versioned preview terms and no-purchase flow stay intact',()=>{
 assert.match(js,/const onboardingVersion='dev-2026-12-19-v1'/);
 assert.match(html,/Its promotional link is optional in this preview/);
 assert.match(html,/You can review the documents without purchasing anything/);
 assert.match(js,/onboardingReady&&!onboardingBusy&&count===4/);
 assert.match(html,/No real report retrieval is enabled/);
});
