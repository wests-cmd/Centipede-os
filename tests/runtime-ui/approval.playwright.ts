import {test,expect} from '@playwright/test';

test('real Node service: locked approval, owner unlock, review, approve and deny with fixture readback',async ({page,request})=>{
  const upstream='http://127.0.0.1:32191';
  const ids:string[]=[];
  for(const operation of ['fixture-approve','fixture-deny']){
    const response=await request.post(upstream+'/security/approvals',{data:{capability:'process.execute',operation,parameters:{argv:['fixture-only']}}});
    expect(response.ok()).toBeTruthy();ids.push((await response.json()).id);
  }
  await page.addInitScript(()=>{
    localStorage.setItem('centipede_first_run_completed','true');
    localStorage.setItem('centipede_kingdom_url',location.origin+'/api/v1/kingdom');
  });
  await page.goto('/');
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Apps',exact:true}).click();
  await page.getByRole('region',{name:'Application directory'}).getByRole('button',{name:'Security & Approvals',exact:true}).click();
  await expect(page.getByText(ids[0],{exact:true})).toBeVisible();
  const first=page.locator('div').filter({has:page.getByText(ids[0],{exact:true})}).filter({has:page.getByRole('button',{name:'Approve',exact:true})}).last();
  await expect(first.getByRole('button',{name:'Approve',exact:true})).toBeDisabled();
  await page.getByLabel(/Unlock real Kingdom task actions/).fill('fixture-only-owner-code-not-a-real-secret-123456');
  await page.getByRole('button',{name:'Unlock',exact:true}).click();
  await first.getByRole('button',{name:'Approve',exact:true}).click();
  await expect(page.getByRole('region',{name:'Review exact Kingdom approval'})).toContainText('fixture-only');
  await page.getByRole('button',{name:'Confirm approve',exact:true}).click();
  await expect(page.getByText('Kingdom confirmed approval '+ids[0]+': approved.',{exact:false})).toBeVisible();
  const second=page.locator('div').filter({has:page.getByText(ids[1],{exact:true})}).filter({has:page.getByRole('button',{name:'Deny',exact:true})}).last();
  await second.getByRole('button',{name:'Deny',exact:true}).click();
  await page.getByRole('button',{name:'Confirm deny',exact:true}).click();
  await expect(page.getByText('Kingdom confirmed approval '+ids[1]+': denied.',{exact:false})).toBeVisible();
  const records=await (await request.get(upstream+'/security/approvals')).json();
  expect(records.find((a:{id:string})=>a.id===ids[0]).status).toBe('approved');
  expect(records.find((a:{id:string})=>a.id===ids[1]).status).toBe('denied');
});
