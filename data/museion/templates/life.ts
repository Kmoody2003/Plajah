export default String.raw`
# biology,environment,mathematics | common | A population that fills its space | Fast at first, then slower as room runs out
$ \frac{dN}{dt}=rN\left(1-\frac NK\right)
N0 = 20; %? At the start | animals | 1 to 100000
r = 0.5; %? Growth | per year | 0.01 to 5
K = 1000; %? Most the place can feed | animals | 10 to 10000000
years = 25; %? Time | years | 1 to 200
t = linspace(0, years, 300);
N = K./(1 + (K/N0 - 1)*exp(-r*t));
plot(t, N)
title('Population')
xlabel('Years')
ylabel('Animals')
play(5)
now_ = N(end) %= At the end | animals
if N0 < K/2
  half = log(K/N0 - 1)/r %= Half full after | years
end
! half 7.7836

# biology,environment,mathematics | common | Hunters and hunted | Foxes and rabbits rise and fall in turn
$ \dot x=ax-bxy,\quad\dot y=cxy-dy
a = 0.6; %? Rabbits born | per year each | 0.05 to 3
b = 0.03; %? Rabbits each fox catches | share per year | 0.001 to 0.2
c = 0.01; %? Foxes born for each catch | share | 0.0005 to 0.1
d = 0.5; %? Foxes lost | per year each | 0.05 to 3
[t, y] = ode45(@(t, y) [a*y(1) - b*y(1)*y(2); c*y(1)*y(2) - d*y(2)], linspace(0, 50, 600), [60; 10]);
plot(t, y)
legend('Rabbits', 'Foxes')
title('Hunters and hunted')
xlabel('Years')
ylabel('Animals')
play(8)
rabbits = d/c %= Rabbits, on average
foxes = a/b %= Foxes, on average
! rabbits 50
! foxes 20

# biology,data,mathematics | common | How an outbreak spreads | The classic model, with contacts you can change
$ \dot S=-\beta SI,\quad\dot I=\beta SI-\gamma I
R0 = 3; %? People each ill person infects at the start | people | 0.5 to 18
days = 7; %? Days a person can pass it on | days | 1 to 30
immune = 0; %? Already immune | percent | 0 to 95
S0 = 1 - immune/100;
[t, y] = ode45(@(t, y) [-R0/days*y(1)*y(2); R0/days*y(1)*y(2) - y(2)/days], linspace(0, 40*days, 500), [S0 - 0.0001; 0.0001]);
plot(t, 100*y(:, 2), t, 100*(S0 - y(:, 1)))
legend('Ill now', 'Ill so far')
title('The outbreak')
xlabel('Days')
ylabel('Percent of people')
play(6)
worst = 100*max(y(:, 2)) %= Most ill at once | percent
ever = 100*(S0 - y(end, 1)) %= Ill in the end | percent
stop = 100*max(0, 1 - 1/R0) %= Immune people needed to stop it | percent
! worst 30.05 0.5
! ever 94.05 0.3

# biology | common | Genes in balance | Shares of each gene pair when nothing is changing them
$ p^2+2pq+q^2=1
sick = 0.04; %? People with two copies | percent | 0.0001 to 100
q = sqrt(sick/100);
gene = 100*q %= Share of the gene | percent
carry = 100*2*q*(1 - q) %= People who carry one copy | percent
one_in = 1/(2*q*(1 - q)) %= That is one person in
x = linspace(0, 1, 101);
plot(100*x, 100*x.^2, 100*x, 200*x.*(1 - x), 100*x, 100*(1 - x).^2)
legend('Two copies', 'One copy', 'None')
title('Gene pairs')
xlabel('Share of the gene, percent')
ylabel('Percent of people')
! carry 3.92

# biology,chemistry | common | How fast an enzyme works | Speed against how much there is to work on
$ v=\frac{V_{max}[S]}{K_m(1+[I]/K_i)+[S]}
Vmax = 100; %? Top speed | µmol per minute | 0.1 to 10000
Km = 5; %? Amount for half speed, Km | mmol/L | 0.001 to 1000
S = 10; %? Amount to work on | mmol/L | 0.001 to 1000
I = 0; %? Blocker | mmol/L | 0 to 1000
Ki = 2; %? Blocker’s strength, Ki | mmol/L | 0.001 to 1000
v = Vmax*S/(Km*(1 + I/Ki) + S) %= Speed | µmol per minute
x = linspace(0, 10*Km, 200);
plot(x, Vmax*x./(Km + x), x, Vmax*x./(Km*(1 + I/Ki) + x))
legend('No blocker', 'With blocker')
title('Enzyme speed')
xlabel('Amount to work on, mmol/L')
ylabel('µmol per minute')
! v 66.667

# biology,chemistry | common | Find Km and top speed from readings | Fits the enzyme curve to your measurements
S = [1 2 5 10 20 50]; %? Amounts | mmol/L | list
v = [16.7 28.6 50.0 66.7 80.0 90.9]; %? Speeds | µmol per minute | list
miss = @(q) sum((v - q(1)*S./(q(2) + S)).^2);
q = fminsearch(miss, [max(v) median(S)]);
Vmax = q(1) %= Top speed | µmol per minute
Km = q(2) %= Km | mmol/L
x = linspace(0, max(S), 200);
scatter(S, v)
hold on
plot(x, Vmax*x./(Km + x))
legend('Measured', 'Fit')
title('Enzyme fit')
xlabel('mmol/L')
ylabel('µmol per minute')
! Vmax 100 0.5
! Km 5 0.5

# biology,chemistry | common | A substance leaving the blood | For learning. It is not advice on taking medicine
$ C=\frac{F D k_a}{V(k_a-k)}\left(e^{-kt}-e^{-k_at}\right)
D = 200; %? Amount taken | mg | 1 to 2000
V = 40; %? Space it spreads into | litres | 3 to 1000
half = 5; %? Half-life | hours | 0.2 to 100
ka = 1.5; %? How fast it is taken in | per hour | 0.1 to 10
every = 12; %? Taken again every | hours | 2 to 48
k = log(2)/half;
t = linspace(0, 5*every, 600);
C = zeros(size(t));
for j = 0:4
  u = max(0, t - j*every);
  C = C + D*ka/(V*(ka - k))*(exp(-k*u) - exp(-ka*u));
end
plot(t, C)
title('In the blood')
xlabel('Hours')
ylabel('mg per litre')
play(6)
top = log(ka/k)/(ka - k) %= Highest after | hours
first = D*ka/(V*(ka - k))*(exp(-k*top) - exp(-ka*top)) %= Highest from one | mg per litre
! top 1.7493
! first 3.922 0.5

# biology | common | Copying DNA in a tube | How many copies a PCR makes
$ N=N_0(1+E)^n
start = 100; %? Copies at the start | copies | 1 to 1000000
rounds = 30; %? Rounds | rounds | 1 to 45
good = 95; %? How well each round works | percent | 50 to 100
N = start*(1 + good/100)^rounds %= Copies
sees = log(1e10/start)/log(1 + good/100) %= Machine sees it at round
x = 0:45;
plot(x, log10(start*(1 + good/100).^x))
title('Copies, as powers of ten')
xlabel('Round')
ylabel('Zeros after the 1')
! N 5.02e10 1

# biology,chemistry | common | Melting point of a short piece of DNA | For choosing primers
seq = 'ATGCGTACCTGACTGGATCA'; %? Letters | text
s = upper(seq);
AT = sum(s == 'A') + sum(s == 'T');
G = sum(s == 'G') + sum(s == 'C');
n = AT + G %= Letters
gc = 100*G/n %= G and C | percent
if n < 14
  Tm = 2*AT + 4*G %= Melts at about | °C
else
  Tm = 64.9 + 41*(G - 16.4)/n %= Melts at about | °C
end
! gc 50
! Tm 51.78

# biology | common | Energy an animal needs | Big animals burn less for each kilo
$ P=3.4\,M^{0.75}
M = 70; %? Mass | kg | 0.002 to 150000
P = 3.4*M^0.75 %= At rest | W
food = P*86400/4184 %= At rest | kcal a day
x = logspace(-2, 4, 100);
plot(log10(x), 3.4*x.^0.75./x)
title('Energy for each kilo')
xlabel('Mass, as powers of ten (0 is 1 kg)')
ylabel('W per kg')
! P 82.3 0.5

# biology,data | advanced | Luck in small groups | Genes drift by chance, faster in small groups
people = 50; %? Size of the group | animals | 2 to 2000
share = 50; %? Share of the gene at the start | percent | 1 to 99
gens = 100; %? Time | generations | 10 to 400
seed = 1; %? Run again with another number | | 1 to 1000
rng(seed);
P = zeros(gens + 1, 6);  P(1, :) = share/100;
for g = 1:gens
  for j = 1:6
    P(g + 1, j) = mean(rand(2*people, 1) < P(g, j));
  end
end
plot(0:gens, 100*P)
title('Six groups, same start')
xlabel('Generations')
ylabel('Share of the gene, percent')
play(6)
kept = 100*(1 - 1/(2*people))^gens %= Variety left, on average | percent
! kept 36.6 0.2

# biology,data | advanced | Family tree distance from DNA | How long since two species parted
$ d=-\tfrac34\ln\!\left(1-\tfrac43p\right)
same = 988; %? Letters that match | letters | 1 to 1000000
all_ = 1000; %? Letters compared | letters | 10 to 1000000
rate = 0.001; %? Change in each line | per letter in a million years | 0.00001 to 0.1
p = 1 - same/all_;
if p >= 0.75 | p < 0
  age = 'Too different to tell. Check the counts' %= Result
else
  d = -0.75*log(1 - 4*p/3) %= Changes per letter
  age = d/(2*rate) %= They parted about | million years ago
end
! age 6.049

# neuroscience,biology,chemistry | common | Voltage from one ion | Why a resting nerve is negative inside
$ E=\frac{RT}{zF}\ln\frac{[X]_{out}}{[X]_{in}}
out = 5; %? Outside, potassium is 5 | mmol/L | 0.0001 to 1000
in = 140; %? Inside, potassium is 140 | mmol/L | 0.0001 to 1000
z = 1; %? Charge | | -2 to 2
T = 37; %? Temperature | °C | 0 to 45
E = 1000*8.314463*(T + 273.15)/(z*96485.33)*log(out/in) %= Voltage | mV
! E -89.05

# neuroscience,biology | common | Resting voltage of a nerve | Three ions pulling at once
$ V=\frac{RT}{F}\ln\frac{P_K[K]_o+P_{Na}[Na]_o+P_{Cl}[Cl]_i}{P_K[K]_i+P_{Na}[Na]_i+P_{Cl}[Cl]_o}
pNa = 0.04; %? Sodium leak, potassium is 1 | share | 0 to 20
pCl = 0.45; %? Chloride leak | share | 0 to 5
Ko = 5; %? Potassium outside | mmol/L | 1 to 50
V = 26.727*log((Ko + pNa*145 + pCl*7)/(140 + pNa*12 + pCl*110)) %= Resting voltage | mV
spike = 26.727*log((Ko + 20*145 + pCl*7)/(140 + 20*12 + pCl*110)) %= At the top of a spike | mV
! V -70.2 1

# neuroscience,cs | common | A nerve that fires | Feed in current and count the spikes
$ \tau\dot V=-(V-V_{rest})+RI
I = 2; %? Current in | nA | 0 to 10
R = 10; %? Resistance | mega-ohm | 1 to 100
tau = 10; %? Time constant | ms | 1 to 100
t = 0:0.2:200;  V = -70*ones(size(t));  n = 0;
for i = 2:numel(t)
  V(i) = V(i-1) + 0.2/tau*(-(V(i-1) + 70) + R*I);
  if V(i) >= -55
    V(i-1) = 30;  V(i) = -75;  n = n + 1;
  end
end
plot(t, V)
title('Voltage of the nerve')
xlabel('Milliseconds')
ylabel('mV')
play(5)
rate = n/0.2 %= Spikes | per second
least = 15/R %= Least current that fires | nA
! least 1.5

# neuroscience,biology,mathematics | advanced | How a spike is made | Hodgkin and Huxley’s 1952 equations, which won a Nobel Prize
$ C\dot V=I-g_{Na}m^3h(V-E_{Na})-g_Kn^4(V-E_K)-g_L(V-E_L)
I = 10; %? Current in | µA per cm² | 0 to 100
gNa = 120; %? Sodium gates | mS per cm² | 0 to 200
gK = 36; %? Potassium gates | mS per cm² | 0 to 100
function d = nerve(y, I, gNa, gK)
  V = y(1);
  am = 0.1*(V + 40)/(1 - exp(-(V + 40.000001)/10));  bm = 4*exp(-(V + 65)/18);
  ah = 0.07*exp(-(V + 65)/20);                       bh = 1/(1 + exp(-(V + 35)/10));
  an = 0.01*(V + 55)/(1 - exp(-(V + 55.000001)/10)); bn = 0.125*exp(-(V + 65)/80);
  d = [I - gNa*y(2)^3*y(3)*(V - 50) - gK*y(4)^4*(V + 77) - 0.3*(V + 54.387); am*(1 - y(2)) - bm*y(2); ah*(1 - y(3)) - bh*y(3); an*(1 - y(4)) - bn*y(4)];
end
[t, y] = ode45(@(t, y) nerve(y, I, gNa, gK), linspace(0, 100, 1000), [-65; 0.0529; 0.5961; 0.3177]);
plot(t, y(:, 1))
title('Voltage of the nerve')
xlabel('Milliseconds')
ylabel('mV')
play(6)
plot(t, 100*y(:, 2:4))
legend('Sodium gates open (m)', 'Sodium gates ready (h)', 'Potassium gates open (n)')
title('The gates')
xlabel('Milliseconds')
ylabel('Percent')
spikes = sum(y(1:end-1, 1) < 0 & y(2:end, 1) >= 0) %= Spikes in a tenth of a second
top = max(y(:, 1)) %= Highest voltage | mV
! spikes 7
! top 41 5

# neuroscience | common | How fast a nerve signal travels | Wrapped nerves are far faster
$ v_{wrapped}\approx6d,\quad v_{bare}\approx\sqrt{d}
d = 10; %? Width of the nerve fibre | thousandths of a mm | 0.2 to 500
long = 1; %? Distance | m | 0.001 to 30
fast = 6*d %= Wrapped in myelin | m/s
slow = sqrt(d) %= Bare | m/s
save_ = 1000*(long/slow - long/fast) %= Time saved | ms
! fast 60

# neuroscience | advanced | How far a signal spreads in a branch | The cable equation
$ \lambda=\sqrt{\frac{d\,R_m}{4R_i}}
d = 2; %? Width of the branch | thousandths of a mm | 0.1 to 500
Rm = 20000; %? Resistance of the skin | ohm cm² | 500 to 100000
Ri = 150; %? Resistance inside | ohm cm | 20 to 400
L = sqrt(d*1e-4*Rm/(4*Ri))*10 %= Falls to 37% after | mm
x = linspace(0, 4*L, 200);
plot(x, 100*exp(-x/L))
title('Strength of the signal')
xlabel('Millimetres')
ylabel('Percent')
! L 0.8165

# neuroscience,data | common | How well someone tells signal from noise | Sorts skill from a habit of saying yes
$ d'=z(\text{hits})-z(\text{false alarms})
hits = 80; %? Said yes when it was there | percent | 1 to 99
false_ = 20; %? Said yes when it wasn’t | percent | 1 to 99
z = @(p) norm_s_inv(p/100);
skill = z(hits) - z(false_) %= Skill, d′
habit = -(z(hits) + z(false_))/2 %= Habit (below zero means says yes easily)
right = 100*norm_s_dist(skill/2, 1) %= Right answers with no habit | percent
! skill 1.683

# neuroscience,cs | common | How long it takes to point at something | Smaller and farther takes longer
$ T=a+b\log_2\!\left(\frac DW+1\right)
D = 300; %? Distance | mm | 1 to 3000
W = 10; %? Size of the target | mm | 1 to 500
a = 100; %? Time to start | ms | 0 to 500
b = 150; %? Time for each step of difficulty | ms | 20 to 400
hard = log2(D/W + 1) %= Difficulty | bits
T = a + b*hard %= Time | ms
! hard 4.954

# neuroscience,biology | common | What we notice | The least change you can feel, and how strong things seem
$ \frac{\Delta I}{I}=k,\quad S=I^{\,n}
I = 1000; %? What is there now | grams, or any unit | 0.01 to 100000
sense = 'weight'; %? Sense | weight, brightness, loudness, length
k = 0.02;  n = 1.45;
if sense == 'brightness'
  k = 0.079;  n = 0.33;
elseif sense == 'loudness'
  k = 0.048;  n = 0.67;
elseif sense == 'length'
  k = 0.029;  n = 1;
end
least = k*I %= Least change you notice | same unit
twice = 2^n %= Twice as much feels like | times
! least 20

# neuroscience,cs | advanced | Learning by timing | Nerves that fire together join together
$ \Delta w=A_+e^{-\Delta t/\tau_+}\ (\Delta t>0),\quad -A_-e^{\Delta t/\tau_-}\ (\Delta t<0)
dt = 10; %? Second nerve fires after | ms | -100 to 100
up = 1; %? Most it can grow | percent | 0.1 to 5
down = 0.5; %? Most it can shrink | percent | 0.1 to 5
tp = 17; %? Time for growing | ms | 5 to 50
tm = 34; %? Time for shrinking | ms | 5 to 100
f = @(x) (x > 0).*up.*exp(-abs(x)/tp) - (x < 0).*down.*exp(-abs(x)/tm);
change = f(dt) %= The link changes by | percent
x = linspace(-100, 100, 401);
plot(x, f(x))
title('Change in the link')
xlabel('Milliseconds between the two spikes')
ylabel('Percent')
! change 0.5553

# combat,physics | common | Energy of a strike | Speed matters more than weight
$ E=\tfrac12mv^2
m = 3; %? Weight behind it | kg | 0.2 to 30
v = 9; %? Speed | m/s | 1 to 40
stop = 3; %? Stops in | cm | 0.5 to 30
E = 0.5*m*v^2 %= Energy | J
F = E/(stop/100) %= Average force | N
kg = F/9.81 %= Like the weight of | kg
padded = E/((stop + 3)/100) %= Force with 3 cm of padding | N
! E 121.5
! F 4050

# combat,physics,engineering | common | Leverage | A longer arm turns a small push into a big one
$ F_1d_1=F_2d_2
F = 200; %? Your push | N | 1 to 2000
long = 40; %? From your hands to the turning point | cm | 1 to 200
short = 5; %? From the turning point to the load | cm | 0.5 to 200
turn = F*long/100 %= Turning force | Nm
out = F*long/short %= Force on the load | N
! out 1600

# combat,physics,architecture | common | How hard it is to tip over | A low, wide stance is steady
$ F=\frac{m\,g\,b}{h}
m = 75; %? Mass | kg | 10 to 200
base = 30; %? From the middle to the edge of the stance | cm | 2 to 80
high = 90; %? Height of the middle of the body | cm | 20 to 150
push = 130; %? Height of the push | cm | 20 to 200
F = m*9.81*base/push %= Steady push that starts to tip | N
angle = atan2(base, high)*180/pi %= Leans this far before falling | degrees
! F 169.8

# combat,physics | common | A spin with the arms pulled in | Why a spinning kick speeds up
$ I_1\omega_1=I_2\omega_2
out = 3.5; %? Spread out | kg m² | 0.5 to 10
in = 1.4; %? Pulled in | kg m² | 0.3 to 10
spin = 1.5; %? Turning at first | turns per second | 0.1 to 6
fast = spin*out/in %= Then turning | turns per second
leg = 2*pi*fast*0.9 %= Speed at the end of a 90 cm leg | m/s
! fast 3.75

# combat,physics | common | Flight of an arrow | Energy in the bow, speed and range
$ \tfrac12mv^2=\eta\cdot\tfrac12Fd
F = 400; %? Draw weight | N | 50 to 900
d = 0.7; %? Draw length | m | 0.2 to 1
g = 45; %? Arrow | grams | 10 to 120
good = 65; %? Energy that reaches the arrow | percent | 30 to 90
angle = 40; %? Angle | degrees | 1 to 80
v = sqrt(good/100*F*d/(g/1000)) %= Leaves at | m/s
k = 0.5*1.225*2*pi*0.004^2/(g/1000);
[t, y] = ode45(@(t, y) [y(3); y(4); -k*hypot(y(3), y(4))*y(3); -9.81 - k*hypot(y(3), y(4))*y(4)], linspace(0, 2*v*sind(angle)/9.81, 300), [0; 1.5; v*cosd(angle); v*sind(angle)]);
up = y(:, 2) >= 0;
far = max(y(up, 1)) %= Lands at | m
plot(y(up, 1), y(up, 2))
title('Flight of the arrow')
xlabel('Metres')
ylabel('Metres')
axis equal
play(4)
! v 63.6

# combat,data | common | Ratings | Chance to win, and the new rating after
$ E=\frac1{1+10^{(R_b-R_a)/400}}
a = 1600; %? Your rating | points | 100 to 3500
b = 1700; %? Their rating | points | 100 to 3500
K = 32; %? Most a match can move it | points | 5 to 64
result = 'win'; %? Result | win, draw, loss
s = 1;
if result == 'draw'
  s = 0.5;
elseif result == 'loss'
  s = 0;
end
E = 1/(1 + 10^((b - a)/400));
chance = 100*E %= Your chance before | percent
new_ = a + K*(s - E) %= Your new rating | points
x = -600:10:600;
plot(x, 100./(1 + 10.^(-x/400)))
title('Chance to win')
xlabel('Points ahead')
ylabel('Percent')
! chance 35.99
! new_ 1620.5

# combat,biology | common | Heart rate for training | Zones from your resting rate. Ask a doctor before hard training if you have a health problem
$ HR=HR_{rest}+x\,(HR_{max}-HR_{rest})
age = 30; %? Age | years | 12 to 90
rest = 60; %? Resting heart rate | beats a minute | 35 to 110
top = 208 - 0.7*age %= Highest, about | beats a minute
easy = rest + 0.6*(top - rest) %= Easy training starts | beats a minute
hard = rest + 0.8*(top - rest) %= Hard training starts | beats a minute
! top 187
! easy 136.2

# combat,neuroscience | common | Time to react | Can you move before it lands?
speed = 10; %? Speed of the strike | m/s | 1 to 40
far = 1; %? Distance | m | 0.2 to 30
react = 220; %? Time to notice and choose | ms | 120 to 600
move = 130; %? Time to move | ms | 30 to 500
lands = 1000*far/speed %= It lands in | ms
need = react + move %= You need | ms
safe = need/1000*speed %= Distance that gives you time | m
! safe 3.5

# combat,history,mathematics | advanced | Two armies wearing each other down | Lanchester’s laws, used by historians to test old battles
$ \dot A=-bB,\quad\dot B=-aA
A = 1000; %? First side | soldiers | 10 to 1000000
B = 800; %? Second side | soldiers | 10 to 1000000
a = 0.05; %? How hard the first hits | each an hour | 0.001 to 1
b = 0.05; %? How hard the second hits | each an hour | 0.001 to 1
edge = a*A^2 - b*B^2;
T = 3/sqrt(a*b);
[t, y] = ode45(@(t, y) [-b*max(0, y(2))*(y(1) > 0); -a*max(0, y(1))*(y(2) > 0)], linspace(0, T, 400), [A; B]);
plot(t, max(0, y))
legend('First side', 'Second side')
title('Soldiers left')
xlabel('Hours')
play(6)
if edge > 0
  who = 'First side' %= Holds the field
  left = sqrt(edge/a) %= Left standing | soldiers
else
  who = 'Second side' %= Holds the field
  left = sqrt(-edge/b) %= Left standing | soldiers
end
! left 600
`;
