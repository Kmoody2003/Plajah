// The short forms printed on drawings, in our own words. One line each: short | full | trades | what | why.
// Trades: A architecture, S structure, C civil and survey, P plumbing, M mechanical, E electrical, F fire, D product drafting, X electronics, * all.
// A leading ! marks a short form that is also an everyday word, so it only counts when written with dots or beside a number.
export const ABBREVIATIONS = `
AB|anchor bolt|S A|A bolt cast into concrete to hold down a column or a wall.|It has to be in place before the concrete sets, so its position is checked early.
ABV|above|*|The thing noted is higher up than the level you are looking at.|A plan is a cut looking down, so things overhead need saying in words.
AC|air conditioning|M A|Cooling for the air in a room.|
AC|asphaltic concrete|C|The black paving most roads are made of.|
AC|alternating current|E X|Electric current that swings back and forth, as wall outlets supply.|
ACI|American Concrete Institute|S|The body that writes the usual US rules for concrete.|Naming the rule saves printing it on the drawing.
ACT|acoustical ceiling tile|A|Lightweight ceiling panels in a metal grid.|They soften sound and lift out, so people can reach the pipes and wires above.
AD|area drain|C P|A drain in an outdoor low spot.|Paving slopes toward it so water has somewhere to go.
ADA|Americans with Disabilities Act|A C|US law that sets access rules for public places.|It explains many widths, clear floor spaces and gentle slopes.
ADJ|adjustable|*|It can be moved or set after it is fitted.|
AFF|above finished floor|A P M E F|A height measured from the floor you walk on, after tile or carpet is down.|The bare slab and the finished floor differ, so a height must say which one it starts from.
AFG|above finished grade|A C E|A height measured from the finished ground.|
AHJ|authority having jurisdiction|*|The office or person who approves the work locally.|Rules differ from place to place, so the drawing points to whoever decides.
AHU|air handling unit|M|A big box with a fan that heats, cools and filters air for many rooms.|
AISC|American Institute of Steel Construction|S|The body behind the usual US steel shapes and design rules.|
ALT|alternate|*|A second choice that is priced or allowed.|It lets an owner compare costs before deciding.
ALUM|aluminum|A D|Aluminum metal.|
AMP|ampere|E|The unit of electric current.|
ANSI|American National Standards Institute|*|A US body that approves standards.|
AP|access panel|A P M|A small door in a wall or ceiling.|It lets someone reach a valve or a cleanout without cutting the wall open.
APPROX|approximate|*|Near this size, not exact.|It warns you to measure on site.
ARCH|architect or architectural|*|To do with the architect or their drawings.|
ASME|American Society of Mechanical Engineers|D M|The body behind the usual US rules for mechanical drawings and pressure parts.|
ASTM|ASTM International|*|A body that writes tests and grades for materials.|A grade by number is clearer than a word like strong.
AVG|average|*|The middle value of several.|
AWG|American wire gauge|E X|A numbering for wire thickness. A smaller number is a thicker wire.|Thicker wire carries more current without getting hot.
AWS|American Welding Society|S D|The body behind the usual US weld symbols and rules.|
AVB|atmospheric vacuum breaker|P|A fitting that stops dirty water being sucked back into the clean supply.|
BC|bottom of curb|C|The height of the road surface right beside the curb.|With the top of curb it tells you the step height.
BC|bolt circle|D|An imaginary circle that bolt holes sit on.|One size then places every hole at once.
BCD|bolt circle diameter|D|How wide the ring of bolt holes is, measured through hole centers.|
BD|board|A|A sheet or plank.|
BFP|backflow preventer|P C|A valve set that lets water go one way only.|It keeps used water out of the drinking supply.
BLDG|building|*|The building.|
BLK|block|A S|Concrete block, or a solid piece of wood between studs.|
BLKG|blocking|A S|Short solid pieces of wood fixed between studs or joists.|They give screws something solid to bite, for a grab bar or a cabinet.
BLW|below|*|Lower than the level you are looking at.|
BM|benchmark|C|A fixed point whose height is known.|Every other height on the site is measured from it, so everyone agrees.
BM|beam|S A|A long part that carries load across a gap.|
BO|bottom of|S A|The underside of the thing named next.|
BOB|bottom of beam|S A|The height of the underside of a beam.|It tells you the headroom under it.
BOC|back of curb|C|The side of the curb away from the road.|
BOD|bottom of duct|M|The height of the underside of an air duct.|
BOF|bottom of footing|S C|The height of the underside of the footing.|It has to reach firm soil, and below frost where the ground freezes.
BOM|bill of materials|D X|The list of every part and how many.|
BOP|bottom of pipe|P M|The height of the underside of a pipe.|
BOS|bottom of steel|S|The height of the underside of the steel.|
BOT|bottom|*|The lower face or side.|
BRG|bearing|S D|Where one part rests on another, or the part that lets a shaft turn.|
BRKT|bracket|*|A small part that holds up another.|
BTU|British thermal unit|M P|A unit of heat.|Heaters are sized by how many of these they give each hour.
BUR|built-up roof|A|A flat roof made of several layers stuck together.|
BVC|begin vertical curve|C|Where a road starts to bend up or down.|
BW|bottom of wall|C|Finished ground height at the foot of a site wall.|With TW it gives the height you see. Offices differ, so check the key.
BW|bandwidth|X|The range of frequencies a part can pass.|
CAB|cabinet|A|A cabinet.|
CB|catch basin|C|A box under a grate that catches rain and lets grit settle before the pipe.|The ground slopes to it, so it should be the lowest spot nearby.
CB|circuit breaker|E|A switch that turns itself off when too much current flows.|It protects the wire in the wall from overheating.
CBORE|counterbore|D|A wider, flat-bottomed step at the top of a hole.|The bolt head sinks in and does not stick out.
CC|center to center|S A D|A spacing measured from the middle of one to the middle of the next.|Middles do not move when the size of the part changes.
CF|cubic feet|C|A volume: one foot each way.|
CFM|cubic feet per minute|M|How much air moves each minute.|It decides the size of the duct and the fan.
CFS|cubic feet per second|C|How much water flows each second.|
CFS|cold-formed steel|S A|Thin steel bent to shape, such as metal studs.|
CG|corner guard|A|A strip that protects a wall corner from knocks.|
CH|ceiling height|A|The height from the floor to the ceiling.|
CHAM|chamfer|D|A corner cut off at an angle.|It takes away the sharp edge and guides parts together.
CHKD|checked|*|A second person looked the drawing over.|
CI|cast iron|P C|Heavy iron poured into a mold, used for quiet drain pipes.|
CIP|cast in place|S C|Concrete poured where it will stay.|
CIRC|circulation or circumference|*|Moving around, or the distance around a circle.|
CJ|control joint|S A C|A planned groove in concrete or block.|Concrete shrinks and cracks as it dries. The groove tells the crack where to go.
CJP|complete joint penetration|S D|A weld that goes the full thickness of the metal.|It can be as strong as the metal itself, and costs more.
CKT|circuit|E X|A complete path for electric current.|
CL|center line|*|The middle of something.|Measuring to the middle still works if the width changes.
CL|closet|A|A cupboard you can step or reach into.|
CLG|ceiling|A M E F|The ceiling.|
CLKG|caulking|A|A soft seal squeezed into a gap.|It keeps water out and still lets the parts move.
CLR|clear|A S C|Open distance with nothing in the way.|It is measured between finished faces, since that is what a person or a wheelchair gets.
CMP|corrugated metal pipe|C|A ribbed steel drain pipe.|
CMU|concrete masonry unit|A S|Concrete block.|Sizes that work in steps of 8 inches save cutting blocks.
CO|cleanout|P C|A capped opening in a drain pipe.|It is where a plumber clears a blockage.
CO|cased opening|A|A trimmed opening in a wall with no door in it.|
COL|column|S A|An upright post that carries load.|
COMM|communications|E|Phone and data wiring.|
CONC|concrete|A S C|Concrete.|
COND|condensate|M P|Water that drips from cooling equipment.|It needs a pipe to a drain.
CONN|connection|S E P|Where two parts join.|
CONST|construction|*|The building work.|
CONT|continuous|*|It runs on without a break.|
CONTR|contractor|*|The company doing the work.|
CPT|carpet|A|Carpet.|
CRS|cold rolled steel|D|Steel rolled at room temperature, smooth and close to size.|
CSK|countersink|D A|A cone-shaped top to a hole.|A flat head screw sits level with the surface.
CT|ceramic tile|A|Fired clay tile.|
CT|current transformer|E|A sensor that measures current without cutting the wire.|
CT|cooling tower|M|A rooftop box that cools water by letting some evaporate.|
CTR|center|*|The middle.|
CTSK|countersunk|D A|Set level with the surface, in a cone-shaped hole.|
CU|copper|P E X|Copper metal.|
CU|cubic|C S|A volume, as in cubic feet.|
CW|cold water|P|The cold water pipe.|
CY|cubic yard|C S|A volume, 27 cubic feet. Concrete and soil are ordered by it in the US.|
DBL|double|*|Two of them together.|
DC|direct current|E X|Current that flows one way, as from a battery.|
DEG|degree|*|A part of a turn. A full circle has 360.|
DEMO|demolition|A|Take this away.|It is shown apart from new work so nothing is removed by mistake.
DET|detail|*|A close-up drawing of one small part.|Small things cannot be seen at the scale of a whole floor.
DF|drinking fountain|P A|A drinking fountain.|
DF|Douglas fir|S|A strong softwood used for beams and joists.|
DHW|domestic hot water|P|Hot water for taps and showers.|
DI|ductile iron|C P|Strong iron pipe that bends a little before it breaks.|
DI|drop inlet|C|An opening that lets rain fall into a storm pipe.|
DIA|diameter|*|The distance across a circle through its middle.|
DIAG|diagonal|*|On a slant, corner to corner.|
DIM|dimension|*|A written size.|The written size wins over measuring the paper.
DISC|disconnect|E M|A switch that cuts all power to one machine.|It sits within sight so the person fixing the machine controls it.
DL|dead load|S|The weight of the building itself.|It never goes away, so it is counted in full.
DMH|drain manhole|C|A covered shaft down to a storm pipe.|
DN|down|A|The stairs or ramp go down in the direction of the arrow.|
DP|depth|D|How deep a hole goes.|
DR|door|A|A door.|
DS|downspout|A C|The pipe that carries roof water down a wall.|Follow it to where the water goes next.
DW|dishwasher|A P|A dishwasher.|
DWG|drawing|*|A drawing.|
DWV|drain, waste and vent|P|The pipes that carry used water away and let air in behind it.|The air stops the water in the traps being sucked out.
EA|each|*|Every one of them.|
ED|exhaust duct|M|A duct that carries used air out.|
EF|exhaust fan|M|A fan that pushes stale or damp air outside.|
EF|each face|S|Put the steel bars near both sides of the wall.|
EGL|energy grade line|C|A line showing the total energy of water along a pipe.|
EIFS|exterior insulation and finish system|A|Foam board with a thin plaster-like coat, on the outside of a wall.|
EJ|expansion joint|A S C|A gap left on purpose.|Buildings grow in heat and shrink in cold, and the gap gives them room.
EL|elevation|*|A height above an agreed zero.|
ELEC|electrical|*|To do with electric power.|
ELEV|elevation or elevator|A S C|A height, or a flat view of one side, or a lift. The words around it tell you which.|
EMBED|embedment|S|How far a bolt or bar goes into the concrete.|Too shallow and it pulls out.
EMT|electrical metallic tubing|E|Thin steel tube that wires run through.|
ENCL|enclosure|*|The box or walls around something.|
EOP|edge of pavement|C|Where the paving stops.|
EP|electrical panel|E|The box of breakers that feeds the circuits.|
EPDM|EPDM rubber|A|A black rubber sheet used on flat roofs.|
EQ|equal|A D|These gaps are all the same size.|The builder divides what is really there, so small errors are shared out.
EQUIP|equipment|*|Machines and appliances.|
ESEW|emergency shower and eyewash|P A|A place to rinse off chemicals fast.|
EVC|end vertical curve|C|Where a road finishes bending up or down.|
EW|each way|S|Bars run in both directions, like a net.|
EWC|electric water cooler|P|A drinking fountain that chills the water.|
EWH|electric water heater|P|A tank that heats water with electricity.|
EXH|exhaust|M|Used air going out.|
EXIST|existing|*|Already there and staying unless noted.|
EXP|expansion or exposed|A S|Room to grow, or left in view. The words around it tell you which.|
EXT|exterior|A|Outside.|
FA|fire alarm|E F|The fire alarm system.|
FACP|fire alarm control panel|E F|The main box of the fire alarm. Firefighters read it first.|
FAB|fabricate|S D|Make it in a workshop.|
FAO|finish all over|D|Smooth every surface of the part.|
FC|foot candle|E|A unit of light falling on a surface.|
FCF|feature control frame|D|The row of boxes that holds a geometric tolerance.|
FD|floor drain|P A|A drain set in the floor.|The floor slopes to it a little.
FD|fire damper|M F|A flap in a duct that shuts in a fire.|It stops the duct becoming a tunnel for fire through a wall.
FDC|fire department connection|F P C|Where firefighters pump water into the sprinklers.|
FDN|foundation|S A|The part that passes the weight to the ground.|
FE|fire extinguisher|F A|A fire extinguisher.|
FEC|fire extinguisher cabinet|F A|A cabinet with an extinguisher in it.|
FF|finished floor|A C S|The top of the floor you walk on.|
FFE|finished floor elevation|C A|The height of the finished floor above the site zero.|Water runs away only if the ground outside is lower than this.
FFL|finished floor level|A S C|The height of the floor you walk on. Common in UK and metric drawings.|
FG|finished grade|C|The ground height when the work is done.|
FH|fire hydrant|C F|A fire hydrant.|It must stay clear and easy to reach.
FH|flat head|D|A screw with a flat top and a cone under it.|
FHC|fire hose cabinet|F|A cabinet with a fire hose in it.|
FIM|full indicator movement|D|How far a dial gauge swings as the part turns one full time.|
FIN|finish|*|The final surface.|
FIXT|fixture|P E|A sink, toilet or light that is fixed in place.|
FL|flow line|C|The lowest line in a pipe or gutter, where water runs.|Flow needs this line to keep falling.
FL|floor|A|The floor.|
FLA|full load amps|E M|The current a motor draws when it works as hard as it is rated to.|
FLASH|flashing|A|Thin metal or membrane that turns water out at a joint.|Most leaks start where two things meet.
FLEX|flexible|M E|It can bend.|
FLR|floor|A S|The floor.|
FO|face of|A S|Measure to the surface of the thing named next.|
FOC|face of concrete|A S|Measure to the concrete surface.|
FOF|face of finish|A|Measure to the finished wall surface.|
FOM|face of masonry|A|Measure to the brick or block surface.|
FOS|face of stud|A S|Measure to the bare stud, before the wallboard goes on.|The framer works before the wallboard exists, so this is the face they can find.
FOW|face of wall|A|Measure to the wall surface.|
FPM|feet per minute|M|How fast air moves in a duct.|
FR|fire rated|A F|Tested to hold back fire for a stated time.|
FRP|fiberglass reinforced plastic|A|Tough plastic sheet used where walls get wet.|
FRT|fire retardant treated|A S|Wood treated so it burns more slowly.|
FS|floor sink|P|A square drain box in the floor for kitchen equipment.|
FS|far side|S D|Put it on the side you cannot see.|
FT|feet|*|Feet. One foot is 12 inches or 304.8 mm.|
FTG|footing|S A|A wide pad of concrete under a wall or column.|It spreads the weight, as a snowshoe does.
FURN|furnish or furniture|A|Supply it, or it is furniture. The words around it tell you which.|
FURR|furring|A|Thin strips that space a surface off the wall.|
FV|field verify|*|Measure it on site before making anything.|Real buildings are rarely exactly as drawn.
GA|gauge|A S D|A number for sheet metal thickness. A bigger number is thinner.|
GALV|galvanized|A S D|Steel coated with zinc.|The zinc gives itself up first, so the steel rusts later.
GB|grab bar|A P|A strong rail beside a toilet or shower.|It must hold a person's weight, so the wall needs solid backing.
GB|grade break|C|A line where the slope of the ground changes.|
GB|grade beam|S|A concrete beam at ground level.|
GC|general contractor|*|The company in charge of the building work.|
GEN|general|*|Applies in most places.|
GFCI|ground fault circuit interrupter|E|An outlet that cuts power in a split second if current leaks.|It saves lives near water. Many countries call the same idea an RCD.
GFI|ground fault interrupter|E|Another name for a GFCI outlet or breaker.|
GI|galvanized iron|A|Steel sheet with a zinc coat.|
GL|glass|A|Glass.|
GL|glulam|S|A beam made of wood layers glued together.|
GLB|glued laminated beam|S A|A beam made of wood layers glued together.|Long, straight and strong, without needing a giant tree.
GND|ground|E X|The zero point of a circuit, or a path to the earth.|
GPM|gallons per minute|P C|How much water flows each minute.|
GR|grade|C S|The ground surface, or a quality mark for a material.|
GRD|grade|C|The ground surface.|
GSF|gross square feet|A|Total floor area, walls and all.|
GV|gate valve|P C|A valve that is either fully open or fully shut.|
GWB|gypsum wallboard|A|Drywall.|
GYP|gypsum|A|The chalky mineral inside drywall. It holds water in its crystals, which slows fire.|
HB|hose bibb|P|An outdoor tap for a hose.|
HC|hollow core|A S|A door or floor slab with empty space inside.|
HCP|handicap parking or access|A C|An older term for accessible.|Accessible is the word used now.
HD|hold-down|S|A steel anchor that stops the end of a wall lifting.|Wind pushes a wall sideways, and one end tries to rise.
HD|head|A|The top of a door or window opening.|
HDPE|high density polyethylene|C P|A tough plastic used for pipes.|
HDR|header|A S|A short beam over a door or window.|It carries the weight around the hole.
HDWD|hardwood|A|Wood from broad-leaved trees.|
HDWR|hardware|A|Hinges, locks and handles.|
HGL|hydraulic grade line|C|How high water would rise in open pipes along a drain.|If this line is above the ground, water comes out of the grate.
HGT|height|*|How tall it is.|
HM|hollow metal|A|A steel door or frame.|
HOA|hand, off, auto|E M|A switch with three choices: run now, stay off, or let the controls decide.|
HORIZ|horizontal|*|Level, side to side.|
HP|high point|C A|The highest spot. Water runs away from it on every side.|
HP|horsepower|E M|A unit of motor power, about 746 watts.|
HP|heat pump|M|A machine that moves heat in or out instead of making it.|
HR|hour|*|An hour, often a fire rating.|
HR|handrail|A|A rail to hold.|
HRC|Rockwell C hardness|D|A test number for how hard steel is.|
HSS|hollow structural section|S|A square, rectangular or round steel tube.|
HT|height|*|How tall it is.|
HTR|heater|M E|A heater.|
HVAC|heating, ventilation and air conditioning|M A|Everything that warms, cools and moves the air.|
HW|hot water|P|The hot water pipe.|
HWR|hot water return|P|A pipe that brings unused hot water back to the heater.|Hot water is then ready at a far tap without a long wait.
HWS|hot water supply|P M|Hot water going out to where it is used.|
HYD|hydrant|C F|A fire hydrant.|
IBC|International Building Code|A S F|A model building code many US places adopt, often with changes.|
IC|integrated circuit|X|A chip.|
ID|inside diameter|*|The width of the hole in a pipe or ring.|
IE|invert elevation|C P|The height of the inside bottom of a pipe.|Water sits on the bottom, so slope is worked out from here.
IG|isolated ground|E|A ground wire kept apart from the others.|It keeps electrical noise off delicate equipment.
IGU|insulated glass unit|A|Two or three panes with a sealed gap between them.|The still gap slows heat.
!IN|inches|*|Inches. One inch is 25.4 mm.|
INCL|include|*|It is part of this.|
INFO|information|*|Information.|
INSUL|insulation|A M P|Material that slows heat or sound.|
INT|interior|A|Inside.|
INV|invert|C P|The inside bottom of a pipe.|Water sits on the bottom, so slope is worked out from here.
IP|iron pin|C|A metal rod marking a property corner.|
ISO|International Organization for Standardization|D *|A body that writes standards used in most of the world.|
JB|junction box|E|A box where wires join.|Joins stay inside a box you can open, so a hot one cannot start a hidden fire.
JST|joist|S A|One of many small beams side by side under a floor or ceiling.|
JT|joint|*|Where two pieces meet.|
KD|kiln dried|S A|Wood dried in an oven.|Dry wood shrinks and twists less later.
KIP|a thousand pounds of force|S|1,000 pounds of force.|Shorter to write on big loads.
KO|knockout|E|A round piece of a metal box you punch out to pass a wire.|
KSI|kips per square inch|S D|A unit of strength: thousands of pounds on each square inch.|
KVA|kilovolt ampere|E|A unit of size for transformers and generators.|
KW|kilowatt|E M|A unit of power, 1,000 watts.|
LAM|laminate|A|Thin layers stuck together.|
LAV|lavatory sink|P A|A bathroom sink for washing hands.|
LB|pound|*|A pound of weight.|
LCD|liquid crystal display|X|A flat screen.|
LDR|leader|A|A pipe for roof water. On product drawings, the line from a note to a part.|
LED|light emitting diode|X E|A part that lights up when current goes through it the right way.|
LF|linear feet|A C|Length only, however wide.|
LH|left hand|A D|Hinges or threads go the left way.|
LIN|linoleum|A|A floor sheet made from linseed oil and cork.|
LL|live load|S|The weight of people, furniture and things that come and go.|It changes, so the rules set a safe amount to allow for.
LLH|long leg horizontal|S|For a steel angle, the longer side lies flat.|
LLV|long leg vertical|S|For a steel angle, the longer side stands up.|
LMC|least material condition|D|The part at the size where it has the least metal: biggest hole, smallest pin.|
LOC|location|*|Where it goes.|
LOD|limit of disturbance|C|The line that digging must not cross.|It protects trees and keeps mud on site.
LP|low point|C A|The lowest spot. Water collects here, so look for a drain.|
LP|lighting panel|E|A box of breakers for the lights.|
LS|lift station|C|A pit with pumps that push sewage uphill.|
LS|landscaping|C|Planted ground.|
LSL|laminated strand lumber|S|Wood strands glued into a straight, stable board.|
LT|light|E A|A light, or one pane of glass.|
LTG|lighting|E|The lights.|
LVL|laminated veneer lumber|S|A strong beam made of thin wood layers glued together.|
LVR|louver|A M|Slats that let air in and keep rain out.|
MATL|material|*|What it is made of.|
MAU|makeup air unit|M|A machine that brings fresh air in to replace air a hood pushes out.|
MAX|maximum|*|No more than this.|
MB|machine bolt|S D|An ordinary bolt with a square or hex head.|
MBH|thousand BTU per hour|M|A unit for heater size.|
MCB|main circuit breaker|E|The one switch that turns off the whole panel.|
MCC|motor control center|E|A cabinet of starters for many motors.|
MDF|medium density fiberboard|A|A smooth board made of fine wood fibers.|
MDF|main distribution frame|E|The room where a building's data lines come together.|
MDP|main distribution panel|E|The first big panel after the power comes in.|
MECH|mechanical|*|Heating, cooling and air equipment.|
MED|medium|*|In the middle.|
MEP|mechanical, electrical and plumbing|*|The pipes, ducts and wires as a group.|They all want the same space above the ceiling, so they are checked together.
MEZZ|mezzanine|A|A part floor between two floors.|
MFR|manufacturer|*|The company that makes it.|
MH|manhole|C|A covered shaft down to a buried pipe. Many offices now say maintenance hole.|One goes at each bend, so a straight cleaning tool can reach every length.
MH|mounting height|E|How high to fix a light or a device.|
MIL|a thousandth of an inch|X D|0.001 inch. It is not a millimeter.|
MIN|minimum|*|No less than this.|
MISC|miscellaneous|*|Various small things.|
MLO|main lugs only|E|A panel with no main switch of its own. It is turned off somewhere else.|
MMC|maximum material condition|D|The part at the size where it has the most metal: smallest hole, biggest pin.|That is the tightest fit, so it is the case to check.
MO|masonry opening|A S|The hole left in a brick or block wall for a door or window.|
MOD|modify|*|Change it.|
MR|moisture resistant|A|Made to cope with damp air.|
MTD|mounted|*|Fixed on.|
MTL|metal|A|Metal.|
NA|not applicable|*|It does not count here.|
NC|normally closed|E M X|Shut, or passing current, until something acts on it.|Chosen so that a broken wire shows up at once.
NC|noise criteria|M A|A score for how loud the air system may be.|
NEC|National Electrical Code|E|The usual US wiring rules, NFPA 70.|
NEUT|neutral|E|The wire that carries current back.|
NFPA|National Fire Protection Association|F E|The body behind many US fire rules and the electrical code.|
NG|natural grade|C|The ground as it was before work.|
NIC|not in contract|*|Shown so you know it is there, but someone else supplies it.|It stops the same thing being priced twice, or not at all.
NL|night light|E|A light that stays on all night.|
!NO|number|*|A number.|
!NO|normally open|E M X|Open, or not passing current, until something acts on it.|
NOM|nominal|*|A name size, not the real one. A 2x4 is really 1 1/2 by 3 1/2 inches.|The name comes from before the wood was dried and planed smooth.
NPT|national pipe thread, tapered|D P|A pipe thread that gets tighter as it goes in.|The taper wedges shut to help it seal.
NS|near side|S D|Put it on the side facing you.|
NSF|net square feet|A|Floor area you can really use.|
NTS|not to scale|*|Do not measure this drawing. Read the numbers.|
OA|outside air|M|Fresh air from outdoors.|
OA|overall|A D|From one end to the other.|
OC|on center|S A|A spacing measured from the middle of one to the middle of the next.|It keeps every gap equal, and lets 4 foot sheets land on a stud.
OCEW|on center each way|S|The same spacing in both directions, like a net.|
OD|outside diameter|*|The full width of a pipe or rod.|
!OF|overflow|P C|Where water goes when the main drain is blocked.|
OFCI|owner furnished, contractor installed|*|The owner buys it and the builder fits it.|
!OFF|office|A|An office.|
!OH|overhead|A E|Above you.|
!OH|overhang|A|The part of a roof that sticks out past the wall.|
OHE|overhead electric|C E|Power lines on poles.|Cranes and ladders must keep away.
OPNG|opening|A S|A hole left in a wall or floor.|
OPP|opposite|*|A mirror image, or the other side.|
ORD|overflow roof drain|P A|A second roof drain set a little higher.|If the first one clogs, this one stops the roof filling like a pool.
OSB|oriented strand board|A S|A strong panel made of wood strands.|
PA|public address|E|Loudspeakers for announcements.|
PAF|powder actuated fastener|S A|A nail shot into concrete or steel by a small charge.|
PAR|parallel|*|Side by side and never meeting.|
PB|push button|E X|A button.|
PC|point of curvature|C|Where a straight road starts to bend.|
PC|precast|S A|Concrete made in a factory and carried to site.|
PCB|printed circuit board|X|The board the parts are soldered to.|
PCD|pitch circle diameter|D|How wide the ring of bolt holes is, measured through hole centers.|
PCF|pounds per cubic foot|S|How heavy a material is for its volume.|
PED|pedestrian or pedestal|C S|For people on foot, or a short column.|
PERF|perforated|C A|Full of small holes.|A pipe with holes lets water in from wet soil.
PERP|perpendicular|*|At a right angle.|
PEX|cross-linked polyethylene|P|Bendy plastic water pipe.|
PI|point of intersection|C|Where two straight parts of a road would cross.|
PJP|partial joint penetration|S D|A weld that goes only part way through the metal.|
PKG|package or parking|*|A group sold together, or parking. The words around it tell you which.|
PL|property line|C A|The edge of the land.|What you may build depends on how far you are from it.
PL|plate|S D|A flat piece of steel.|
PLAM|plastic laminate|A|A hard, thin plastic surface glued to board.|
PLBG|plumbing|P|Water and drain pipes.|
PLF|pounds per linear foot|S|Load spread along a beam or wall.|
PLYWD|plywood|A S|A panel made of thin wood layers with the grain crossed.|Crossing the grain makes it strong both ways.
PNL|panel|A E|A panel.|
POC|point of connection|P C M E|Where the new pipe or wire joins the old.|
POL|polished|A|Rubbed to a shine.|
PRELIM|preliminary|*|Early and likely to change. Do not build from it.|
PROP|proposed|C|New work, not there yet.|
PRV|pressure reducing valve|P M|A valve that brings strong water pressure down.|
PSF|pounds per square foot|S|A load spread over an area, such as snow on a roof.|
PSI|pounds per square inch|S P|Pressure or strength on each square inch.|
PT|pressure treated|A S|Wood with preservative forced into it.|It is used where wood touches concrete or soil, since damp rots plain wood.
PT|point of tangency|C|Where a bend ends and the road is straight again.|
PT|post-tensioned|S|Concrete squeezed by steel cables after it sets.|Never drill it without a scan: the cables are under great force.
PTD|painted|A|Painted.|
PTD|paper towel dispenser|A P|A paper towel holder.|
PUE|public utility easement|C|A strip of land where utility companies may dig.|
PV|photovoltaic|E|Solar panels.|
PVC|polyvinyl chloride|P C A|A common rigid plastic, used for drain pipes.|
PVC|point of vertical curvature|C|Where a road starts to bend up or down.|
PVI|point of vertical intersection|C|Where two road slopes would meet.|
PVMT|pavement|C|The hard road or parking surface.|
PVT|point of vertical tangency|C|Where a road finishes bending up or down.|
PWM|pulse width modulation|X|Switching on and off fast to act like less power.|
PWR|power|E X|Electric power.|
QT|quarry tile|A|Hard, unglazed floor tile.|
QTY|quantity|*|How many.|
RA|return air|M|Room air going back to be warmed or cooled again.|
RB|rubber base|A|A rubber strip where the wall meets the floor.|
RC|reinforced concrete|S|Concrete with steel inside.|Concrete is strong when squeezed and weak when pulled. The steel takes the pull.
RCP|reflected ceiling plan|A E M|A plan of the ceiling.|It is drawn as if the floor were a mirror, so left and right match the floor plan.
RCP|reinforced concrete pipe|C|Concrete drain pipe with steel inside.|
RD|roof drain|P A|A drain on a flat roof.|
RDL|roof drain leader|P|The pipe that carries roof water down through the building.|
REBAR|reinforcing bar|S|Steel bar set inside concrete.|
REC|recessed|A E|Set back into the wall or ceiling.|
RECEPT|receptacle|E|An outlet you plug into.|
REF|reference|D *|For information. Do not use this number to make or check the part.|The same size is controlled somewhere else, and two rules could disagree.
REF|refrigerator|A|A refrigerator.|
REINF|reinforcing|S|Steel that strengthens the concrete.|
REQD|required|*|You must have it.|
REV|revision|*|A change made after the drawing was first issued.|
RFI|request for information|*|A written question from the builder to the designer.|
RH|right hand|A D|Hinges or threads go the right way.|
RH|relative humidity|M|How damp the air is compared with the most it can hold.|
RIM|rim elevation|C|The height of the lid or grate at the top of a manhole.|
RM|room|A|A room.|
RO|rough opening|A S|The hole framed for a door or window, a little bigger than the unit.|The spare room lets it be set level and square.
ROW|right of way|C|Land kept for a road and its utilities.|
RPM|revolutions per minute|M D|How many turns each minute.|
RPZ|reduced pressure zone backflow preventer|P C|A strong kind of backflow preventer that dumps water rather than let it go back.|
RTU|rooftop unit|M|A heating and cooling machine on the roof.|It keeps noise and repairs out of the rooms, and the roof must carry it.
RVL|reveal|A|A small shadow gap where two surfaces meet.|
RWL|rain water leader|P A|The pipe that carries roof water down.|
SA|supply air|M|Fresh warm or cool air going into a room.|
SAN|sanitary|P C|Used water from toilets and sinks.|It is kept apart from rain water, which does not need the same cleaning.
SC|solid core|A|A door that is solid inside.|
SC|slip critical|S|Bolts so tight that friction stops the plates moving.|
SCH|schedule|*|A table, or the wall thickness of a pipe.|
SCHED|schedule|*|A table that lists doors, windows, beams or finishes.|One table is easier to change than notes all over the plan.
SD|storm drain|C|A pipe for rain water.|
SD|smoke detector|E F|A smoke alarm sensor.|
SD|smoke damper|M|A flap in a duct that shuts when there is smoke.|
SDR|standard dimension ratio|C P|Pipe width divided by wall thickness. A smaller number is a thicker, stronger wall.|
SECT|section|*|A view of something cut open.|
SF|square feet|*|An area: one foot by one foot.|
SF|supply fan|M|The fan that pushes air into the rooms.|
SFACE|spotface|D|A shallow flat cut around a hole.|It gives the bolt head a flat seat on a rough part.
SHT|sheet|*|One page of the set, or sheet metal.|
SHTG|sheathing|A S|Panels nailed to the outside of the frame.|They stop the frame leaning over in wind.
SIM|similar|*|The same as the detail named, apart from small obvious differences.|
SMH|sanitary manhole|C|A covered shaft down to a sewer pipe.|
SMLS|seamless|D|Pipe with no welded seam.|
SOG|slab on grade|S A|A concrete floor poured on the ground.|
SOV|shut-off valve|P|A valve that stops the water to one thing.|
SP|space|A E|A space.|
SPEC|specification|*|The written book of quality and method that goes with the drawings.|
SPKLR|sprinkler|F|A fire sprinkler.|
SQ|square|*|Square, or a square unit.|
SS|stainless steel|A S D P|Steel that resists rust.|
SS|sanitary sewer|C|A pipe for used water from toilets and sinks.|
SSK|service sink|P|A low, deep sink for mops.|
ST|storm sewer|C|A pipe for rain water.|
STA|station|C|A distance along a road. 12+50 is 1,250 feet from the start.|One number then finds any spot on a long road.
STC|sound transmission class|A|A score for how well a wall stops sound. Higher is quieter.|
STD|standard|*|The usual one.|
STIFF|stiffener|S|A plate that stops thin steel buckling.|
STL|steel|S A D|Steel.|
STOR|storage|A|A storage room.|
STRUCT|structural|S A|To do with the parts that hold the building up.|
SUSP|suspended|A|Hung from above.|
SW|switch|E X|A switch.|
SW|sidewalk|C|A sidewalk.|
SWBD|switchboard|E|A large set of main switches.|
SWPPP|stormwater pollution prevention plan|C|The plan that keeps mud and chemicals out of streams during the work.|
SYM|symmetrical|*|The same on both sides of the middle.|Only half needs sizes, so there is less to get wrong.
SYP|southern yellow pine|S|A strong softwood used for framing.|
TB|terminal block|E X|A row of screws where wires join.|
TBD|to be determined|*|Not decided yet.|
TBM|temporary benchmark|C|A point of known height used during the work.|
TC|top of curb|C|The height of the top of the curb.|
TDH|total dynamic head|P C|How hard a pump must push, counted as a height of water.|
TEL|telephone|E|Telephone.|
TEMP|temporary or tempered|A|Not for keeps, or safety glass. The words around it tell you which.|
TG|top of grate|C|The height of the grate where rain goes in.|
THD|thread|D|The spiral on a screw or in a nut.|
THK|thick|*|How thick it is.|
THRU|through|D S|The hole goes all the way through.|
TIR|total indicator reading|D|How far a dial gauge swings as the part turns one full time.|
TME|to match existing|A|Make the new work look like the old.|
!TO|top of|S A|The upper surface of the thing named next. Usually written T.O.|
TOB|top of beam|S|The height of the top of the beam.|
TOC|top of concrete|S A|The height of the top of the concrete.|
TOF|top of footing|S A|The height of the top of the footing.|
TOL|tolerance|D|How far from perfect a size may be.|
!TOP|top of plate|A S|The top of the wood on top of a wall, where the roof or floor sits.|
TOS|top of steel or slab|S A|The height of the top of the steel or slab. Check the key: offices use it both ways.|
TOW|top of wall|S A C|The height of the top of the wall.|
TP|test point|X|A bare spot on a board to touch with a meter.|
TPO|thermoplastic polyolefin|A|A white plastic sheet used on flat roofs.|White bounces sunlight away and keeps the roof cooler.
TW|top of wall|C|The height of the top of a site wall.|
TYP|typical|*|Do the same everywhere this happens, unless noted.|It is drawn once so that a change is made once.
UC|undercounter|A|Fits below the counter.|
UG|underground|C E|Buried.|
UGE|underground electric|C E|Buried power lines.|Call for utility marking before you dig.
UL|Underwriters Laboratories|E F A|A body that tests products for safety. A UL number names one tested design.|
UNC|unified coarse thread|D|The everyday inch screw thread, with fewer turns to the inch.|It goes in fast and forgives a little dirt.
UNF|unified fine thread|D|An inch screw thread with more turns to the inch.|It holds a little stronger and adjusts more finely.
UNO|unless noted otherwise|*|This is the rule, except where the drawing says something else.|
UON|unless otherwise noted|*|This is the rule, except where the drawing says something else.|
UPS|uninterruptible power supply|E|Batteries that keep things running when the power stops.|
UR|urinal|P A|A urinal.|
VAC|volts, alternating current|E X|Voltage from a wall-type supply.|
VAV|variable air volume|M|A box that opens or closes to give each room the air it needs.|
VB|vapor barrier|A|A sheet that slows damp air passing through a wall or floor.|Damp air that reaches a cold layer turns to water inside the wall.
VCC|positive supply|X|The positive power rail of a circuit.|
VCT|vinyl composition tile|A|A hard-wearing floor tile often seen in schools.|
VDC|volts, direct current|E X|Voltage from a battery-type supply.|
VDD|positive supply|X|The positive power rail, usually of a CMOS chip.|
VEST|vestibule|A|A small lobby with two sets of doors.|One door shuts before the next opens, so less heat escapes.
VERT|vertical|*|Straight up and down.|
VFD|variable frequency drive|E M|A box that changes how fast a motor turns.|A fan at part speed uses far less power.
VIF|verify in field|*|Measure it on site before making anything.|Real buildings are rarely exactly as drawn.
VOL|volume|*|How much space it fills.|
VSS|zero supply|X|The zero volt or lowest rail of a chip.|
VTR|vent through roof|P|The pipe that lets drain air out above the roof.|Without it, flowing water would suck the traps dry and let the smell in.
WC|water closet|P A|A toilet.|
WC|water column|M|A unit of small air or gas pressures: inches of water.|
WD|wood|A S|Wood.|
WH|water heater|P|A water heater.|
WIC|walk-in closet|A|A closet big enough to walk into.|
WM|water meter|P C|The meter that counts water used.|
WM|washing machine|A P|A washing machine.|
WP|weatherproof|E|Made to be out in the rain.|
WP|waterproofing|A|A layer that keeps water out.|
WP|work point|S|An exact point that several parts are measured from.|
WR|water resistant|A|Copes with splashes and damp.|
WSE|water surface elevation|C|How high the water comes up to.|
WT|weight|*|How heavy it is.|
WV|water valve|C P|A valve on the water pipe.|
WWF|welded wire fabric|S|A steel net set in a slab. Newer drawings say WWR.|It holds small cracks closed.
WWM|welded wire mesh|S|A steel net set in a slab.|It holds small cracks closed.
WWR|welded wire reinforcement|S|A steel net set in a slab.|It holds small cracks closed.
XFMR|transformer|E|A device that changes voltage.|
YD|yard|C|A yard, 3 feet.|
W/|with|*|With.|
W/O|without|*|Without.|
T&G|tongue and groove|A S|Boards with a ridge on one edge that fits a slot in the next.|The edges hold each other level.
R&S|rod and shelf|A|A closet rail with a shelf over it.|
A/C|air conditioning|M A|Cooling for the air in a room.|
I/O|input and output|X|Signals going in and out.|
P&ID|piping and instrumentation diagram|M P|A diagram of pipes, valves and gauges, not to scale.|
`;
