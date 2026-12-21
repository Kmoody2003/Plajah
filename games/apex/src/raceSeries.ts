import type { CarDef, RaceSignature } from './garage/catalog';

export const series = [
  {id:'foundry_88',kind:'stock',make:'Foundry',name:'88 Stock Eight',color:0xe44822,pi:857,hp:670,kg:1490,engine:'5.8L pushrod V8',bank:'muscle_v8',rpm:8900,aero:1.12,summary:'A heavy stock coupe with a five-speed dog box and strong corner-exit torque.'},
  {id:'arrow_27',kind:'speedway',make:'Arrow',name:'27 Speedway',color:0x1476bb,pi:953,hp:720,kg:835,engine:'2.2L twin-turbo V6',bank:'v6_sedan',rpm:12000,aero:1.85,summary:'Open wheels, a protective aeroscreen and a low-drag speedway wing.'},
  {id:'meridian_f9',kind:'formula',make:'Meridian',name:'F9 Grand Prix',color:0x049a83,pi:997,hp:985,kg:806,engine:'1.6L turbo hybrid V6',bank:'sports_sedan_20t',rpm:13700,aero:2.55,summary:'A halo-equipped single-seater with an eight-speed gearbox and high cornering downforce.'},
  {id:'vesper_24',kind:'endurance',make:'Vesper',name:'24 Endurance',color:0xffb221,pi:969,hp:680,kg:1030,engine:'3.8L twin-turbo V8',bank:'hypercar_tt_v8',rpm:8500,aero:2.04,summary:'A closed-cockpit distance racer with covered wheels, a dorsal fin and a long diffuser.'},
  {id:'vesper_51',kind:'endurance',make:'Vesper',name:'51 Prototype',color:0x09603a,pi:969,hp:680,kg:1030,engine:'3.8L twin-turbo V8',bank:'hypercar_tt_v8',rpm:8500,aero:2.04,summary:'An emerald long-distance prototype with a central driving position, raised fenders and a roof-fed twin-turbo V8.'},
];
export const raceDesign = (id:string) => series.find(d=>d.id===id);
function card(d:typeof series[number]) {
  const open=d.kind==='formula'||d.kind==='speedway';
  const profile=open?'M32 116L118 99L172 75L194 86L246 98L354 118L346 128H36Z':
    d.kind==='stock'?'M30 125L36 91L109 83L143 54H216L267 89L341 98L357 126Z':'M26 127L40 92L142 84Q182 39 233 90L309 91L358 126Z';
  return 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 180"><rect width="380" height="180" fill="#161c26"/><path fill="#'+d.color.toString(16).padStart(6,'0')+'" d="'+profile+'"/><path d="M37 90V57H22M20 57H65" stroke="#88919b" stroke-width="6"/><path d="M148 105h63" stroke="white" stroke-width="5"/>'+[93,287].map(x=>'<circle cx="'+x+'" cy="118" r="32" fill="#090b0d"/><circle cx="'+x+'" cy="118" r="18" stroke="#88919b" stroke-width="3" fill="#20232c"/>').join('')+'</svg>');
}
export const seriesCars:CarDef[]=series.map(d=>({
  id:d.id,make:d.make,name:d.name,pi:d.pi,drivetrain:'RWD',powertrain:'ice',aspiration:d.kind==='stock'?'Naturally Aspirated':'Twin-Turbo',
  hp:d.hp,kg:d.kg,engineText:d.engine,soundBank:d.bank,archetype:'track',body:d.id==='vesper_51'?'scan':'procedural',price:0,unlock:{kind:'start'},summary:d.summary,
  sheetUrl:d.id==='vesper_51'?'/games/apex/car/vesper_51_hy/card.jpg':card(d)
}));
export const seriesPhysics:Record<string,RaceSignature>=Object.fromEntries(series.map(d=>[d.id,{
  character:d.summary,tyre:'semiSlick',fw:d.kind==='stock'?0.52:0.44,redline:d.rpm,aero:d.aero,grip:d.kind==='stock'?1:1.12,cg:d.kind==='stock'?0.45:0.30,lsd:0.62,
  ratios:d.kind==='stock'?[2.85,2.05,1.54,1.22,1]:d.kind==='formula'?[3.1,2.51,2.1,1.78,1.53,1.33,1.17,1.04]:d.kind==='speedway'?[3.1,2.3,1.83,1.49,1.24,1.04]:[3.1,2.4,1.92,1.58,1.32,1.12,0.96]
} satisfies RaceSignature]));
