(async () => {   // from a fresh page: join the open world and say where this player stands
  for (let i = 0; i < 60 && !document.getElementById('onlineHubBtn'); i++) await new Promise(r => setTimeout(r, 1000));
  document.getElementById('onlineHubBtn').click();
  [...document.querySelectorAll('button')].find(b => /ENTER ONLINE OPEN WORLD/.test(b.textContent)).click();
  for (let i = 0; i < 80 && __fhOnline.rt?.phase !== 'running'; i++) await new Promise(r => setTimeout(r, 500));
  return { phase: __fhOnline.rt?.phase, btn: document.getElementById('onlineHubBtn').textContent };
})()
