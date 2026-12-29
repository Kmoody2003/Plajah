export default String.raw`
# engineering,architecture | common | Will this beam bend too much? | A beam held at both ends with a weight in the middle
$ \delta=\frac{FL^3}{48EI},\quad\sigma=\frac{FL}{4S}
F = 5; %? Weight in the middle | kN | 0.1 to 500
L = 4; %? Length | m | 0.2 to 30
b = 100; %? Width | mm | 5 to 1000
h = 250; %? Height | mm | 5 to 2000
what = 'timber'; %? Material | timber, steel, aluminium
E = 11;  most = 16;
if what == 'steel'
  E = 200;  most = 235;
elseif what == 'aluminium'
  E = 70;  most = 160;
end
I = b*h^3/12;
sag = F*1000*(L*1000)^3/(48*E*1000*I) %= Bends | mm
stress = F*1000*L*1000/4/(b*h^2/6) %= Stress | MPa
used = 100*stress/most %= Share of its strength used | percent
allowed = L*1000/360 %= Usual limit on bending | mm
x = linspace(0, L, 100);  u = min(x, L - x);
plot(x, -sag*(3*u/L - 4*(u/L).^3))
title('Shape of the beam')
xlabel('Metres')
ylabel('mm')
! sag 4.655
! stress 4.8

# engineering,architecture | common | When a column buckles | Thin columns bend sideways long before they crush
$ P=\frac{\pi^2EI}{(KL)^2}
E = 200; %? Stiffness, steel is 200 | GPa | 0.01 to 1000
L = 3; %? Height | m | 0.1 to 50
d = 60; %? Outside width of the round tube | mm | 5 to 2000
wall = 4; %? Thickness of the tube | mm | 0.5 to 200
ends = 'both pinned'; %? Ends | both pinned, both fixed, one fixed and one free, one fixed and one pinned
K = 1;
if ends == 'both fixed'
  K = 0.5;
elseif ends == 'one fixed and one free'
  K = 2;
elseif ends == 'one fixed and one pinned'
  K = 0.699;
end
in = max(0, d - 2*wall);
I = pi*(d^4 - in^4)/64;
P = pi^2*E*1000*I/(K*L*1000)^2/1000 %= Buckles at | kN
squash = P*1000/(pi*(d^2 - in^2)/4) %= Stress then | MPa
! P 60.7 1

# engineering | common | Stretch and safety | How much a rod grows, and how close it is to giving way
$ \sigma=\frac FA,\quad\Delta L=\frac{FL}{AE}
F = 20; %? Pull | kN | 0.01 to 10000
d = 12; %? Width of the rod | mm | 0.5 to 500
L = 2; %? Length | m | 0.01 to 100
E = 200; %? Stiffness | GPa | 0.01 to 1000
yield_ = 250; %? Strength | MPa | 1 to 3000
s = F*1000/(pi*d^2/4) %= Stress | MPa
grow = s*L*1000/(E*1000) %= Grows by | mm
safe = yield_/s %= Safety factor
! s 176.84
! grow 1.7684

# engineering,environment | common | Water through a pipe | Speed, kind of flow and pressure lost
$ h_f=f\frac{L}{D}\frac{v^2}{2g},\quad\frac1{\sqrt f}=-2\log\!\left(\frac{\varepsilon}{3.7D}+\frac{2.51}{Re\sqrt f}\right)
Q = 2; %? Flow | litres a second | 0.001 to 1000
D = 50; %? Inside width | mm | 2 to 2000
L = 100; %? Length | m | 0.1 to 10000
rough = 0.045; %? Roughness, steel is 0.045 | mm | 0 to 5
v = Q/1000/(pi*(D/1000)^2/4) %= Speed | m/s
Re = v*D/1000/1.004e-6 %= Reynolds number
if Re < 2300
  f = 64/Re;
  kind = 'Smooth' %= Flow
else
  g = fzero(@(x) x + 2*log10(rough/D/3.7 + 2.51*x/Re), [1 25]);
  f = 1/g^2;
  kind = 'Swirling' %= Flow
end
head = f*L/(D/1000)*v^2/19.62 %= Height lost | m
bar_ = head*998.2*9.81/1e5 %= Pressure lost | bar
! v 1.0186
! head 2.506 0.5

# engineering,architecture,environment | common | Heat through a wall | Layers of a wall and what they save
$ U=\frac1{R_{in}+\sum d/k+R_{out}},\quad q=UA\Delta T
thick = [102 100 100 13]; %? Layers, outside first | mm | list
k = [0.77 0.035 0.13 0.25]; %? How well each carries heat | W/m K | list
A = 40; %? Area | m² | 1 to 5000
dT = 20; %? Warmer inside by | °C | 1 to 60
R = 0.13 + 0.04 + sum(thick/1000./k);
U = 1/R %= U-value | W/m² K
loss = U*A*dT %= Heat lost | W
day = loss*24/1000 %= Each day | kWh
bar(1:numel(k), thick/1000./k)
title('What each layer adds')
xlabel('Layer')
ylabel('Resistance, m² K/W')
! U 0.2512

# engineering | common | Gears | Trade speed for turning force
$ i=\frac{z_2}{z_1}
z1 = 15; %? Teeth on the driving gear | teeth | 5 to 300
z2 = 45; %? Teeth on the other gear | teeth | 5 to 300
rpm = 3000; %? Driving speed | turns a minute | 1 to 50000
T = 2; %? Driving force | Nm | 0.001 to 10000
good = 97; %? Efficiency | percent | 30 to 100
ratio = z2/z1 %= Ratio
slow = rpm/ratio %= Turns at | turns a minute
strong = T*ratio*good/100 %= Turning force | Nm
power = T*rpm*2*pi/60 %= Power in | W
! power 628.32

# engineering | common | Pressure in a tank | Stress in the wall of a round tank
$ \sigma=\frac{pr}{t}
p = 10; %? Pressure | bar | 0.1 to 1000
d = 600; %? Width | mm | 10 to 20000
t = 5; %? Wall | mm | 0.2 to 200
most = 250; %? Strength of the metal | MPa | 10 to 2000
around = p*0.1*d/2/t %= Stress around | MPa
along = around/2 %= Stress along | MPa
safe = most/around %= Safety factor
! around 60

# engineering,cs | advanced | Tune a controller | How a thermostat or a cruise control finds its target
$ u=K_pe+K_i\!\int e\,dt+K_d\dot e
Kp = 4; %? Push for the gap | | 0 to 50
Ki = 2; %? Push for a gap that lasts | | 0 to 50
Kd = 1; %? Brake for fast change | | 0 to 20
m = 1; %? Weight of the thing moved | | 0.1 to 20
drag = 1; %? Drag | | 0 to 10
[t, y] = ode45(@(t, y) [y(2); (Kp*(1 - y(1)) + Ki*y(3) - Kd*y(2) - drag*y(2))/m; 1 - y(1)], linspace(0, 20, 800), [0; 0; 0]);
plot(t, y(:, 1), [0 20], [1 1])
legend('Where it is', 'Target')
title('Reaching the target')
xlabel('Seconds')
play(6)
over = 100*max(0, max(y(:, 1)) - 1) %= Goes past by | percent
late = find(abs(y(:, 1) - 1) > 0.02, 1, 'last');
off = find(abs(y(:, 1) - 1) > 0.02);
settle = t(off(end)) %= Settles after | seconds
ends = y(end, 1);
! ends 1 1

# engineering,architecture,physics | common | A steel bridge under a lorry | Plajah Build’s bridge, solved and shown in 3D
span = 48; %? Length | m | 24 to 72
load_ = 40; %? Lorry | tonnes | 5 to 60
beam = 260; %? Size of the beams | mm | 120 to 400
b = bridge(span=span, load=load_, size=beam);
bends = b.sag %= Bends in the middle | mm
used = 100*b.use %= Hardest-working part | percent of its limit
simulate('bridge', span=span, load=load_, size=beam)
ok = used > 0 & bends > 0;
! ok 1

# engineering,earth,architecture | common | A tower in an earthquake | Plajah Build’s tower, shaken and shown in 3D
storeys = 10; %? Storeys | storeys | 3 to 24
quake = 0.2; %? Strength of the shaking | of gravity | 0.02 to 0.6
rhythm = 0.6; %? Shakes | per second | 0.2 to 4
w = tower(storeys=storeys, quake=quake, rhythm=rhythm);
own = w.frequency %= The tower’s own rhythm | shakes per second
sway = w.sway %= The roof moves | mm
simulate('tower', storeys=storeys, quake=quake, rhythm=rhythm)
ok = own > 0 & sway > 0;
! ok 1

# architecture | common | Comfortable stairs | Steps that suit how people walk
$ 2r+g\approx630\text{ mm}
rise = 2800; %? Floor to floor | mm | 200 to 10000
want = 175; %? Height you want for a step | mm | 100 to 220
n = ceil(rise/want) %= Steps
r = rise/n %= Each step is high | mm
g = 630 - 2*r %= Each step is deep | mm
run_ = (n - 1)*g/1000 %= Floor length needed | m
slope = atan2(r, g)*180/pi %= Slope | degrees
if r > 190 | g < 250
  check_ = 'Steep. Check your local building rules' %= Check
else
  check_ = 'Comfortable. Check your local building rules' %= Check
end
! n 16
! g 280

# architecture,physics | common | Echo in a room | How long a sound takes to fade
$ T_{60}=\frac{0.161V}{\sum S\alpha}
V = 1000; %? Space | m³ | 10 to 100000
walls = 600; %? Walls and ceiling | m² | 10 to 50000
hard = 0.05; %? How much they soak up | share | 0.01 to 1
people = 100; %? People | people | 0 to 5000
soft = 40; %? Soft panels | m² | 0 to 5000
A = walls*hard + people*0.5 + soft*0.8;
T = 0.161*V/A %= Sound fades in | seconds
if T < 0.8
  good = 'Speech' %= Best for
elseif T < 1.6
  good = 'Speech with music' %= Best for
else
  good = 'Choirs and organs' %= Best for
end
! T 1.4375

# architecture,environment | common | Daylight in a room | Share of the light outside that reaches the desk
$ DF=\frac{W\,T\,\theta}{A(1-R^2)}
W = 4; %? Glass | m² | 0.2 to 200
A = 90; %? All inside surfaces | m² | 10 to 5000
sky = 65; %? Angle of sky the window sees | degrees | 1 to 90
T = 0.68; %? Light the glass lets in | share | 0.1 to 0.95
R = 0.5; %? Light the walls return | share | 0.1 to 0.8
DF = W*T*sky/(A*(1 - R^2)) %= Daylight | percent of outside
desk = DF/100*10000 %= On a cloudy day | lux
! DF 2.619

# architecture,engineering | advanced | The best shape for an arch | A hanging chain, turned over, carries itself
$ y=a\cosh\frac xa
span = 20; %? Width | m | 1 to 200
rise = 8; %? Height | m | 0.5 to 200
weight = 10; %? Weight of the arch | kN per metre | 0.1 to 1000
a = fzero(@(a) a*(cosh(span/2/a) - 1) - rise, [span/40 span*200]);
long = 2*a*sinh(span/2/a) %= Length of the arch | m
push = weight*a %= Sideways push at the foot | kN
down = weight*long/2 %= Weight on each foot | kN
x = linspace(-span/2, span/2, 200);
plot(x, rise - a*(cosh(x/a) - 1), x, rise*(1 - (2*x/span).^2))
legend('Hanging chain', 'Parabola')
title('Shape of the arch')
xlabel('Metres')
ylabel('Metres')
axis equal
foot = rise - a*(cosh(span/2/a) - 1) + 1;
! foot 1

# architecture,engineering | common | Wind on a building | Push of the wind on a flat side
$ F=\tfrac12\rho v^2C_dA
v = 40; %? Gust | m/s | 1 to 90
wide = 20; %? Width | m | 1 to 500
high = 30; %? Height | m | 1 to 900
Cd = 1.3; %? Shape number, a box is about 1.3 | | 0.4 to 2.2
q = 0.5*1.225*v^2 %= Pressure | Pa
F = q*Cd*wide*high/1000 %= Push | kN
turn = F*high/2 %= Tries to tip it with | kNm
! F 764.4

# architecture | common | How many people can leave in time? | Door width and distance for a room
people = 200; %? People | people | 1 to 20000
doors = 2; %? Doors | doors | 1 to 50
wide = 1000; %? Width of each door | mm | 700 to 5000
far = 30; %? Longest walk | m | 1 to 200
through = 1.3*max(0.1, wide/1000 - 0.3)*(doors - (doors > 1));
queue = people/through %= Time in the queue, one door blocked | seconds
walk = far/1.2 %= Longest walk | seconds
total = max(queue, walk) %= Everyone is out in about | seconds
note = 'A first estimate. Your local fire rules decide' %= Remember
! total 219.8

# cs,mathematics | common | How algorithms slow down | The same job at different sizes
n = 1000000; %? Things to handle | things | 2 to 1000000000
speed = 100; %? Steps the computer does | million a second | 1 to 100000
s = speed*1e6;
half = log2(n)/s*1e6 %= Find in a sorted list | µs
one = n/s*1000 %= Look at each once | ms
sort_ = n*log2(n)/s*1000 %= Sort | ms
pairs = n^2/s/3600 %= Compare every pair | hours
x = 1:50;
plot(x, log2(x), x, x, x, x.*log2(x), x, x.^2/5)
legend('Halving', 'Each once', 'Sorting', 'Every pair (÷5)')
title('Steps needed')
xlabel('Things')
! pairs 2.7778

# cs,data,networks | common | How much is in a message? | The least space it can take, and why some files won’t shrink
$ H=-\sum p\log_2p
message = 'ABRACADABRA'; %? Message | text
u = unique(1*message);
p = arrayfun(@(c) mean(1*message == c), u);
H = -sum(p.*log2(p)) %= In each letter | bits
least = H*numel(message) %= The whole message, at least | bits
plain = 8*numel(message) %= As plain text | bits
! H 2.040

# cs,engineering | common | Will more processors help? | The part that can’t be shared sets the limit
$ S=\frac1{(1-p)+p/n}
p = 95; %? Work that can be shared | percent | 1 to 99.99
n = 16; %? Processors | processors | 1 to 100000
S = 1/((1 - p/100) + p/100/n) %= Faster by | times
limit = 1/(1 - p/100) %= Never more than | times
x = 1:256;
plot(x, 1./((1 - p/100) + p/100./x))
title('Speed-up')
xlabel('Processors')
ylabel('Times faster')
! S 9.1429

# cs,mathematics,data | common | Chance that two match | Shared birthdays, and clashing codes
$ p\approx1-e^{-n(n-1)/2N}
n = 23; %? People or codes | items | 2 to 1000000000
N = 365; %? Possible values | values | 2 to 1000000000000
p = 100*(1 - exp(-n*(n - 1)/(2*N))) %= Chance of a match | percent
half = 0.5 + sqrt(0.25 + 2*N*log(2)) %= Even chance with | items
x = linspace(1, 3*half, 200);
plot(x, 100*(1 - exp(-x.*(x - 1)/(2*N))))
title('Chance of a match')
xlabel('Items')
ylabel('Percent')
! p 50.0 0.1

# cs,networks | common | How strong is a password? | Time to try half of all choices
$ H=L\log_2N
L = 12; %? Length | characters | 1 to 64
kind = 'letters and numbers'; %? Made of | small letters, letters and numbers, everything on the keyboard, words from a list
N = 62;
if kind == 'small letters'
  N = 26;
elseif kind == 'everything on the keyboard'
  N = 94;
elseif kind == 'words from a list'
  N = 7776;
end
bits = L*log2(N) %= Strength, if chosen at random | bits
years = 2^(bits - 1)/1e11/31557600 %= At 100 billion tries a second | years
! bits 71.45

# cs,networks,mathematics | advanced | Rank pages by their links | The idea that started Google
$ r=\frac{1-d}{n}+d\,Mr
d = 85; %? Chance to follow a link | percent | 1 to 99
% Row i, column j is 1 when page j links to page i.
A = [0 0 1 0; 1 0 0 0; 1 1 0 1; 0 0 0 0];
n = size(A, 1);
M = A./max(1, sum(A, 1));
M(:, sum(A, 1) == 0) = 1/n;
r = ones(n, 1)/n;
for k = 1:200
  r = (1 - d/100)/n + d/100*M*r;
end
rank_ = 100*r' %= Share for each page | percent
bar(1:n, 100*r)
title('Importance of each page')
xlabel('Page')
ylabel('Percent')
top = max(100*r);
! top 39.4 0.5

# cs,data,neuroscience | advanced | Teach one artificial nerve | Watch it learn to split two groups
$ w\leftarrow w-\eta\,\nabla L
rate = 0.5; %? Step size | | 0.01 to 5
steps = 200; %? Lessons | lessons | 5 to 1000
apart = 2; %? How far apart the groups are | | 0.2 to 6
rng(3);
X = [randn(60, 2); randn(60, 2) + apart];  y = [zeros(60, 1); ones(60, 1)];
w = [0; 0; 0];  Z = [ones(120, 1) X];  loss = zeros(1, steps);
for k = 1:steps
  p = 1./(1 + exp(-Z*w));
  loss(k) = -mean(y.*log(p + 1e-12) + (1 - y).*log(1 - p + 1e-12));
  w = w - rate*Z'*(p - y)/120;
end
right = 100*mean((Z*w > 0) == (y == 1)) %= Right answers | percent
x = linspace(min(X(:, 1)), max(X(:, 1)), 20);
scatter(X(1:60, 1), X(1:60, 2))
hold on
scatter(X(61:120, 1), X(61:120, 2))
plot(x, -(w(1) + w(2)*x)/w(3))
legend('First group', 'Second group', 'What it learned')
title('Two groups and the line between')
hold off
plot(1:steps, loss)
title('Mistakes get smaller')
xlabel('Lesson')
play(4)
better = loss(end) < loss(1);
! better 1

# networks,cs | common | Why the internet slows down | A line that fills up makes everyone wait
$ T=\frac{1}{\mu-\lambda}
in = 800; %? Packets arriving | a second | 1 to 1000000
out = 1000; %? Packets the link can send | a second | 1 to 1000000
busy = 100*in/out %= Link in use | percent
if in < out
  wait_ = 1000/(out - in) %= Time in line and sending | ms
  line = (in/out)^2/(1 - in/out) %= Waiting on average | packets
else
  wait_ = 'It grows without end' %= Time in line
end
x = linspace(0, 0.97, 200);
plot(100*x, 1000./(out*(1 - x)))
title('Delay')
xlabel('Link in use, percent')
ylabel('Milliseconds')
! line 3.2

# networks,physics | common | Fastest a channel can carry | No clever trick can beat this limit
$ C=B\log_2(1+S/N)
B = 20; %? Width of the channel | MHz | 0.001 to 10000
db = 25; %? Signal above the noise | dB | -20 to 80
C = B*log2(1 + 10^(db/10)) %= Limit | Mbit/s
! C 166.2

# networks,physics,engineering | common | Will the radio reach? | Signal left after a distance, in the open
$ L=20\log d+20\log f+32.44
p = 20; %? Power sent | dBm | -30 to 80
gain = 6; %? Both antennas together | dBi | -10 to 120
f = 2400; %? Frequency | MHz | 1 to 100000
d = 0.1; %? Distance | km | 0.001 to 1000000
need = -70; %? Least the receiver needs | dBm | -150 to 0
loss = 20*log10(d) + 20*log10(f) + 32.44 %= Lost on the way | dB
got = p + gain - loss %= Arrives with | dBm
far = 10^((p + gain - need - 20*log10(f) - 32.44)/20) %= Reaches about | km
! loss 80.04

# networks | common | Data in flight | Fill the pipe, or the link sits idle
$ BDP=B\times RTT
B = 1000; %? Speed | Mbit/s | 0.1 to 400000
rtt = 80; %? There and back | ms | 0.1 to 2000
loss = 0.01; %? Packets lost | percent | 0.0001 to 10
window = B*1e6*rtt/1000/8/1e6 %= Buffer needed | MB
tcp = 1460*8/(rtt/1000)*1.22/sqrt(loss/100)/1e6 %= One classic TCP stream reaches | Mbit/s
! window 10
! tcp 17.8 0.5

# networks,physics | common | Delay from distance | Light in glass takes time too
km = 5600; %? Length of the cable | km | 0.01 to 40000
size_ = 1500; %? Packet | bytes | 40 to 9000
speed = 1000; %? Link | Mbit/s | 0.01 to 800000
fly = km/204.2 %= Travel | ms
send = size_*8/(speed*1000) %= Sending | ms
back = 2*(fly + send) %= There and back, at best | ms
! fly 27.42

# networks | common | Addresses in a network | From the number after the slash
$ 2^{32-p}
p = 26; %? Number after the slash | | 0 to 32
all_ = 2^(32 - p) %= Addresses
use = max(all_ - 2*(p < 31), 1) %= For devices
b = @(k) 256 - 2^(8 - min(8, max(0, p - 8*k)));
mask_ = [b(0) b(1) b(2) b(3)] %= Mask
last = b(3);
! use 62
! last 192

# networks,mathematics,engineering | advanced | How many phone lines are enough? | Chance that a caller finds every line busy
$ B=\frac{A^N/N!}{\sum_{k=0}^N A^k/k!}
calls = 120; %? Calls in the busy hour | calls | 1 to 1000000
long = 3; %? Length of a call | minutes | 0.1 to 60
lines = 10; %? Lines | lines | 1 to 500
A = calls*long/60 %= Load | Erlang
B = 1;
for k = 1:lines
  B = A*B/(k + A*B);
end
busy = 100*B %= Finds every line busy | percent
q = 1;  n = 0;
while q > 0.01
  n = n + 1;  q = A*q/(n + A*q);
end
need = n %= Lines for 1 in 100 | lines
! busy 4.314
! need 13

# networks,data,history | advanced | Six steps between strangers | A few long links make the world small
n = 200; %? People | people | 20 to 400
k = 3; %? Neighbours known on each side | people | 1 to 10
far = 5; %? Links moved to someone far away | percent | 0 to 100
function m = steps(n, k, p)
  rng(5);  A = zeros(n, n);
  for i = 1:n
    for j = 1:k
      q = mod(i + j - 1, n) + 1;
      if rand(1, 1) < p
        q = randi(n, 1, 1);
      end
      if q ~= i
        A(i, q) = 1;  A(q, i) = 1;
      end
    end
  end
  tot = 0;  c = 0;
  for s = 1:10:n
    d = -ones(1, n);  d(s) = 0;  now_ = s;  t = 0;
    while numel(now_) > 0
      t = t + 1;
      now_ = find(sum(A(now_, :), 1) > 0 & d < 0);
      d(now_) = t;
    end
    tot = tot + sum(d(d > 0));  c = c + sum(d > 0);
  end
  m = tot/c;
end
before = steps(n, k, 0) %= Steps apart with only neighbours
after = steps(n, k, far/100) %= Steps apart with a few far links
smaller = after < before;
! smaller 1
! before 17.0 1
`;
