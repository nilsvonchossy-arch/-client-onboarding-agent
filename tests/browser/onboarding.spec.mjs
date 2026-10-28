import { test, expect } from '@playwright/test';

test('owner and customer finish an onboarding through the UI',async({page,browser},testInfo)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/');
  await page.getByLabel('Passwort',{exact:true}).fill('browser-ci-password-123');
  await page.getByRole('button',{name:'Arbeitsbereich öffnen'}).click();
  await expect(page.getByRole('heading',{name:'Alles für einen guten Start.'})).toBeVisible();
  await page.getByRole('button',{name:'Neuer Kunde',exact:true}).click();
  await page.getByLabel('Unternehmen',{exact:true}).fill('Testfirma '+testInfo.project.name);
  await page.getByLabel('Kontaktperson',{exact:true}).fill('Anna Test');
  await page.getByLabel('E-Mail-Adresse',{exact:true}).fill('anna@example.com');
  await page.getByLabel('Projekt',{exact:true}).fill('Sanierung Wohnhaus');
  await page.getByLabel(/Projektkontext/).fill('Interner Vermerk nicht für Kunden');
  await page.getByRole('button',{name:'Kunden & Plan anlegen'}).click();
  await expect(page.getByRole('heading',{name:'Testfirma '+testInfo.project.name,exact:true})).toBeVisible();
  await expect(page.getByText('Vorlage',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Portal-Link',exact:true}).click();
  const portalUrl=await page.getByLabel('Portal-Link',{exact:true}).inputValue();
  await page.getByRole('button',{name:'Schließen',exact:true}).click();

  // A separate browser context proves this flow needs no owner session.
  const portalContext=await browser.newContext({viewport:testInfo.project.name==='ipad'?{width:834,height:1194}:{width:1280,height:960}});
  const portal=await portalContext.newPage();
  portal.on('pageerror',error=>errors.push(error.message));
  await portal.goto(portalUrl);
  await expect(portal.getByRole('heading',{name:/Hallo Anna/})).toBeVisible();
  await expect(portal.getByText('Interner Vermerk nicht für Kunden')).toHaveCount(0);
  for(let i=0;i<2;i++){
    await portal.locator('input[type=file]').nth(i).setInputFiles({name:'plan-'+i+'.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\nExample')});
    await expect(portal.getByText('plan-'+i+'.pdf',{exact:true})).toBeVisible();
  }
  await portal.getByRole('button',{name:'Bestätigen',exact:true}).click();
  await expect(portal.getByText('Zur Prüfung',{exact:true})).toHaveCount(3);
  await portal.locator('textarea[name=note]').fill('Bitte den Seiteneingang nutzen.');
  await portal.getByRole('button',{name:'Hinweis speichern'}).click();
  await expect(portal.getByRole('status')).toContainText('Hinweis gespeichert');
  const future=new Date(Date.now()+7*86400000);future.setHours(10,30,0,0);
  const local=new Date(future.getTime()-future.getTimezoneOffset()*60000).toISOString().slice(0,16);
  await portal.getByLabel('Wunschtermin',{exact:true}).fill(local);
  await portal.getByRole('button',{name:'Termin anfragen'}).click();
  await expect(portal.getByText(/Angefragt:/)).toBeVisible();
  await portal.screenshot({path:testInfo.outputPath('customer-portal.png'),fullPage:true});

  await page.reload();
  // Session survives reload; navigate back to the customer through the actual UI.
  await page.getByRole('button',{name:new RegExp('Testfirma '+testInfo.project.name)}).click();
  await expect(page.getByText('Bitte den Seiteneingang nutzen.',{exact:true})).toBeVisible();
  for(let i=0;i<3;i++)await page.getByRole('button',{name:'Freigeben',exact:true}).first().click();
  await expect(page.getByText('Fortschritt · 100%',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Termin bestätigen',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Termin bestätigen',exact:true}).click();
  await expect(page.getByRole('link',{name:'Kalenderdatei laden'})).toBeVisible();
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('link',{name:'Kalenderdatei laden'}).click()]);
  expect(download.suggestedFilename()).toBe('kickoff.ics');
  await page.getByRole('button',{name:'Abschließen',exact:true}).click();
  await expect(page.getByText('Abgeschlossen',{exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('owner-detail.png'),fullPage:true});
  await page.getByRole('button',{name:'Übersicht',exact:true}).click();
  await page.screenshot({path:testInfo.outputPath('dashboard.png'),fullPage:true});

  // Check tablet and mobile layout without relying on visual guesses.
  for(const width of [1440,834,390]){
    await page.setViewportSize({width,height:1000});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  }
  expect(errors).toEqual([]);
  await portalContext.close();
});

test('search, message editor and connection status are usable',async({page})=>{
  await page.goto('/');
  await page.getByLabel('Passwort',{exact:true}).fill('browser-ci-password-123');
  await page.getByRole('button',{name:'Arbeitsbereich öffnen'}).click();
  await page.getByRole('button',{name:'Kunden',exact:true}).click();
  await page.getByRole('button',{name:'Alle',exact:true}).click();
  await page.getByRole('textbox',{name:'Kunden suchen'}).fill('unfindable company');
  await expect(page.getByRole('heading',{name:'Keine passenden Kunden'})).toBeVisible();
  await page.getByRole('textbox',{name:'Kunden suchen'}).fill('Testfirma');
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await page.getByRole('button',{name:/Agent & Entwürfe/}).click();
  await page.locator('.message-row').first().click();
  await expect(page.getByRole('button',{name:'Freigeben & senden'})).toBeDisabled();
  await page.getByLabel('Betreff',{exact:true}).fill('Willkommen an Bord');
  await page.getByRole('button',{name:'Entwurf speichern'}).click();
  await expect(page.getByText('Willkommen an Bord',{exact:true}).first()).toBeVisible();
  await page.getByRole('button',{name:'Verbindungen',exact:true}).click();
  await expect(page.getByRole('heading',{name:'KI-Planung'})).toBeVisible();
  await expect(page.getByText('Noch nicht verbunden',{exact:true})).toBeVisible();
});
