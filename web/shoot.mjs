import puppeteer from 'puppeteer-core';
const B='http://127.0.0.1:5060';
const br = await puppeteer.launch({executablePath:'/usr/bin/google-chrome', headless:'new',
  args:['--no-sandbox','--disable-dev-shm-usage','--font-render-hinting=none']});
const p = await br.newPage();
await p.setViewport({width:1440,height:1000,deviceScaleFactor:1});
const errs=[];
p.on('console', m=>{ if(m.type()==='error') errs.push(m.text()); });
p.on('pageerror', e=>errs.push('PAGEERROR: '+e.message));

await p.goto(B+'/login',{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1200));
await p.screenshot({path:'shots/01-login.png'});
// login
await p.type('input[autocomplete="username"]','admin');
await p.type('input[autocomplete="current-password"]','admin123');
await p.click('button[type="submit"]');
await new Promise(r=>setTimeout(r,2600));
await p.screenshot({path:'shots/02-dashboard.png', fullPage:true});

const pages=[['/invoices','03-invoices'],['/invoices/new','04-invoice-new'],['/customers','05-customers'],
 ['/products','06-products'],['/inventory','07-inventory'],['/purchases','08-purchases'],
 ['/receipts','09-receipts'],['/payments','10-payments'],['/statements','11-statements'],
 ['/reports','12-reports'],['/settings','13-settings'],['/users','14-users'],['/migration','15-migration']];
for (const [u,f] of pages){
  await p.goto(B+u,{waitUntil:'networkidle2'});
  await new Promise(r=>setTimeout(r,1400));
  await p.screenshot({path:`shots/${f}.png`, fullPage:true});
}
// mobile
await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.goto(B+'/',{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1600));
await p.screenshot({path:'shots/16-mobile-dashboard.png', fullPage:true});
await p.goto(B+'/invoices/new',{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1400));
await p.screenshot({path:'shots/17-mobile-invoice.png', fullPage:true});
console.log('ERRORS:', errs.length);
errs.slice(0,15).forEach(e=>console.log(' -',e.slice(0,240)));
await br.close();
