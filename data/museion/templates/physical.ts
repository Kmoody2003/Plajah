export default String.raw`
# physics,engineering,combat | common | Moving energy | How hard a moving thing hits
$ E=\tfrac12mv^2
m = 1200; %? Mass | kg | 1 to 40000
v = 50; %? Speed | km/h | 1 to 400
E = 0.5*m*(v/3.6)^2/1000 %= Energy | kJ
fall = E*1000/(m*9.81) %= The same as falling from | m
x = 0:2:200;
plot(x, 0.5*m*(x/3.6).^2/1000)
title('Twice the speed is four times the energy')
xlabel('Speed, km/h')
ylabel('Energy, kJ')
! E 115.74

# physics,engineering,combat | common | Throw something, with air | The real path beside the path in a vacuum
$ m\dot{\vec v}=m\vec g-\tfrac12\rho C_dA|\vec v|\vec v
v = 40; %? Speed | m/s | 1 to 120
angle = 45; %? Angle | degrees | 1 to 89
m = 0.145; %? Mass | kg | 0.01 to 20
width = 7.4; %? Width of the ball | cm | 1 to 60
Cd = 0.35; %? Drag number | | 0 to 1.2
k = 0.5*1.225*Cd*pi*(width/200)^2/m;
T = 2*v*sind(angle)/9.81;
[t, y] = ode45(@(t, y) [y(3); y(4); -k*hypot(y(3), y(4))*y(3); -9.81 - k*hypot(y(3), y(4))*y(4)], linspace(0, T, 300), [0; 0; v*cosd(angle); v*sind(angle)]);
up = y(:, 2) >= 0;
far = max(y(up, 1)) %= Lands at | m
empty = v^2*sind(2*angle)/9.81 %= With no air | m
high = max(y(:, 2)) %= Highest point | m
plot(y(up, 1), y(up, 2), v*cosd(angle)*t, v*sind(angle)*t - 4.905*t.^2)
legend('With air', 'No air')
title('The path')
xlabel('Metres')
ylabel('Metres')
axis equal
play(4)
! empty 163.1

# physics,engineering,mathematics | common | A pendulum at any angle | Big swings take longer. The school formula misses that
$ \ddot\theta=-\tfrac gL\sin\theta
L = 1; %? Length | m | 0.1 to 50
start = 60; %? Starting angle | degrees | 1 to 175
drag = 0; %? Friction | per second | 0 to 1
small = 2*pi*sqrt(L/9.81) %= School formula | seconds
[t, y] = ode45(@(t, y) [y(2); -9.81/L*sin(y(1)) - drag*y(2)], linspace(0, 5*small, 1500), [start*pi/180; 0]);
i = find(y(1:end-1, 1) > 0 & y(2:end, 1) <= 0, 2);
period = t(i(2)) - t(i(1)) %= Real swing | seconds
plot(t, y(:, 1)*180/pi)
title('Swing')
xlabel('Seconds')
ylabel('Degrees')
play(5*small)
! small 2.0061
! period 2.1529 0.5

# physics,mathematics | advanced | Double pendulum: chaos | Two starts a tiny bit apart soon go different ways
near = 0.01; %? Difference between the two starts | degrees | 0.0001 to 1
start = 120; %? Starting angle | degrees | 10 to 179
long = 12; %? How long to watch | seconds | 4 to 30
function d = twin(y)
  a = y(1) - y(2);  g = 9.81;  q = 3 - cos(2*a);
  d = [y(3); y(4); (-3*g*sin(y(1)) - g*sin(y(1) - 2*y(2)) - 2*sin(a)*(y(4)^2 + y(3)^2*cos(a)))/q; (2*sin(a)*(2*y(3)^2 + 2*g*cos(y(1)) + y(4)^2*cos(a)))/q];
end
r = pi/180;
[t, A] = ode45(@(t, y) twin(y), linspace(0, long, 700), [start*r; start*r; 0; 0]);
[t, B] = ode45(@(t, y) twin(y), linspace(0, long, 700), [(start + near)*r; start*r; 0; 0]);
plot(sin(A(:, 1)) + sin(A(:, 2)), -cos(A(:, 1)) - cos(A(:, 2)), sin(B(:, 1)) + sin(B(:, 2)), -cos(B(:, 1)) - cos(B(:, 2)))
legend('First', 'Second')
title('Path of the lower weight')
xlabel('Metres')
ylabel('Metres')
axis equal
play(long)
gap = abs(A(:, 2) - B(:, 2))/r;
i = find(gap > 30, 1);
if numel(i) > 0
  apart = t(i) %= They part after | seconds
end
e = @(y) y(3)^2 + 0.5*y(4)^2 + y(3)*y(4)*cos(y(1) - y(2)) - 9.81*(2*cos(y(1)) + cos(y(2)));
kept = e(A(end, :))/e(A(1, :));
! kept 1 0.1

# physics,engineering | common | Two waves meeting | Watch them pass through each other and add up
$ y=A\sin(k_1x-\omega_1t)+A\sin(k_2x+\omega_2t)
one = 3; %? Waves in the first | waves | 1 to 12
two = 3; %? Waves in the second | waves | 1 to 12
way = 'towards each other'; %? Direction | towards each other, the same way
s = 1;
if way == 'the same way'
  s = -1;
end
x = linspace(0, 2*pi, 160)';
t = linspace(0, 4*pi, 72);
animate(x, sin(one*(x - t)) + sin(two*(x + s*t)), 8)
title('The two waves together')
xlabel('Place')
ylabel('Height')
tallest = 2 %= Tallest they can be | times one wave
! tallest 2

# physics,engineering | common | Electric circuit basics | Voltage, current, resistance and power
$ V=IR,\quad P=VI
V = 230; %? Voltage | V | 1 to 1000
R = 26.5; %? Resistance | ohm | 0.1 to 10000
hours = 1; %? Time on | hours | 0.1 to 24
I = V/R %= Current | A
P = V*I %= Power | W
used = P*hours/1000 %= Energy used | kWh
! P 1996.2

# physics,engineering | common | A capacitor filling up | The curve behind camera flashes and timers
$ V(t)=V_0\left(1-e^{-t/RC}\right)
V0 = 9; %? Battery | V | 1 to 400
R = 10; %? Resistor | kilo-ohm | 0.1 to 1000
C = 100; %? Capacitor | µF | 0.1 to 5000
tau = R*C/1000 %= Time constant | seconds
half = tau*log(2) %= Half full after | seconds
t = linspace(0, 5*tau, 200);
plot(t, V0*(1 - exp(-t/tau)))
title('Voltage on the capacitor')
xlabel('Seconds')
ylabel('Volts')
play(5)
! tau 1

# physics,astronomy | common | A thin lens | Where the picture forms, and how big
$ \frac1f=\frac1{d_o}+\frac1{d_i}
f = 50; %? Focal length | mm | 5 to 1000
far = 2000; %? Distance to the thing | mm | 10 to 100000
image = 1/(1/f - 1/far) %= Picture forms at | mm
size_ = image/far %= Size of the picture | times real size
! image 51.282

# physics,chemistry | common | Light as particles | Energy of one photon, and whether it can knock out an electron
$ E=\frac{hc}{\lambda},\quad K=E-\phi
nm = 400; %? Colour of the light | nm | 10 to 1500
work = 2.28; %? Energy that holds the electron, sodium is 2.28 | eV | 1.5 to 6
E = 1239.84/nm %= Energy of a photon | eV
if E > work
  leaves = E - work %= The electron leaves with | eV
else
  leaves = 0 %= Too weak to free it | eV
end
! E 3.0996

# physics,astronomy | common | Time slows at speed | What a clock on a fast ship shows
$ \Delta t'=\Delta t\sqrt{1-v^2/c^2}
v = 90; %? Speed | percent of light | 0 to 99.999
years = 10; %? Time on Earth | years | 0.1 to 1000
g = 1/sqrt(1 - (v/100)^2) %= Time slows by | times
ship = years/g %= Time on the ship | years
x = 0:0.5:99;
plot(x, 1./sqrt(1 - (x/100).^2))
title('Slowing of time')
xlabel('Percent of the speed of light')
ylabel('Times slower')
! g 2.2942

# physics,chemistry | advanced | Tunnelling through a wall | Tiny particles sometimes cross walls they can’t climb
$ T=\left[1+\frac{V^2\sinh^2\kappa a}{4E(V-E)}\right]^{-1}
E = 1; %? Energy of the electron | eV | 0.05 to 20
V = 5; %? Height of the wall | eV | 0.1 to 20
a = 0.2; %? Thickness of the wall | nm | 0.02 to 2
function T = through(E, V, a)
  k = 5.1232*sqrt(abs(V - E));
  if abs(V - E) < 1e-9
    T = 1/(1 + (5.1232*a)^2*V/4);
  elseif E < V
    T = 1/(1 + V^2*sinh(k*a)^2/(4*E*(V - E)));
  else
    T = 1/(1 + V^2*sin(k*a)^2/(4*E*(E - V)));
  end
end
chance = 100*through(E, V, a) %= Chance to get through | percent
x = linspace(0.02, 3*V, 300);
plot(x, 100*arrayfun(@(q) through(q, V, a), x))
title('Chance to get through')
xlabel('Energy, eV')
ylabel('Percent')
! chance 4.2085

# physics,engineering,architecture | common | Resonance | Push at the right rhythm and a small force moves a lot
$ \frac{X}{X_{st}}=\frac1{\sqrt{(1-r^2)^2+(2\zeta r)^2}}
own = 2; %? Its own rhythm | shakes per second | 0.1 to 50
push = 1.8; %? The push | shakes per second | 0.1 to 50
damp = 5; %? Damping | percent | 0.5 to 80
z = damp/100;  r = push/own;
bigger = 1/sqrt((1 - r^2)^2 + (2*z*r)^2) %= Moves this much more than a still push | times
x = linspace(0, 2.5*own, 400);
plot(x, 1./sqrt((1 - (x/own).^2).^2 + (2*z*x/own).^2))
title('How much it moves')
xlabel('Pushes per second')
ylabel('Times a still push')
! bigger 4.7565

# physics,engineering,environment | advanced | Heat spreading along a rod | One hot end, one cold end, second by second
$ \frac{\partial T}{\partial t}=\alpha\frac{\partial^2T}{\partial x^2}
hot = 100; %? Hot end | °C | 20 to 1500
cold = 20; %? Cold end and rod | °C | -50 to 100
long = 20; %? Length | cm | 2 to 200
what = 'copper'; %? Metal | copper, aluminium, steel, glass
a = 1.17;
if what == 'aluminium'
  a = 0.97;
elseif what == 'steel'
  a = 0.15;
elseif what == 'glass'
  a = 0.0034;
end
n = 41;  dx = long/(n - 1);  dt = 0.4*dx^2/a;
T = cold*ones(n, 1);  T(1) = hot;  all = T;
for k = 1:71
  for j = 1:14
    T(2:n-1) = T(2:n-1) + 0.4*(T(3:n) - 2*T(2:n-1) + T(1:n-2));
  end
  all = [all T];
end
animate(linspace(0, long, n)', all, 6)
title('Heat along the rod')
xlabel('Centimetres')
ylabel('°C')
shown = 71*14*dt/60 %= Time shown | minutes
middle = T(21) %= Middle at the end | °C
! middle 55.62 0.2

# chemistry,physics | common | Gas law | Pressure, space, amount and heat of a gas
$ PV=nRT
n = 1; %? Amount of gas | mol | 0.01 to 100
V = 22.414; %? Space | litres | 0.1 to 1000
T = 0; %? Temperature | °C | -200 to 1000
P = n*8.314463*(T + 273.15)/V %= Pressure | kPa
atm = P/101.325 %= Pressure | atmospheres
x = linspace(V/5, V*3, 200);
plot(x, n*8.314463*(T + 273.15)./x)
title('Squeeze it and the pressure climbs')
xlabel('Litres')
ylabel('kPa')
! P 101.325 0.05

# chemistry,biology | common | Dilute a solution | How much stock and water to mix
$ C_1V_1=C_2V_2
c1 = 5; %? Strength you have | mol/L | 0.001 to 20
c2 = 0.5; %? Strength you want | mol/L | 0.0001 to 20
v2 = 250; %? How much you want | mL | 1 to 10000
v1 = c2*v2/c1 %= Stock to take | mL
water = v2 - v1 %= Water to add | mL
if c2 > c1
  note = 'You can’t make it stronger by adding water' %= Careful
end
! v1 25

# chemistry,biology | common | Weigh out a chemical | Grams for a solution of a known strength
$ m=C\,V\,M
M = 58.44; %? Molar mass, table salt is 58.44 | g/mol | 1 to 2000
C = 0.9; %? Strength | mol/L | 0.0001 to 20
V = 500; %? Volume | mL | 1 to 10000
grams = M*C*V/1000 %= Weigh out | g
! grams 26.298

# chemistry | common | How sour is a weak acid? | pH of vinegar, lemon and others
$ x^2+K_ax-K_aC=0
C = 0.1; %? Strength | mol/L | 0.00001 to 10
pKa = 4.76; %? pKa, vinegar acid is 4.76 | | -2 to 12
K = 10^(-pKa);
x = (-K + sqrt(K^2 + 4*K*C))/2;
pH = -log10(x) %= pH
split = 100*x/C %= Molecules that let go of a proton | percent
! pH 2.883

# chemistry,biology | common | Mix a buffer | Holds pH steady when acid or base gets in
$ pH=pK_a+\log\frac{[A^-]}{[HA]}
pKa = 7.2; %? pKa, phosphate is 7.2 | | 1 to 13
want = 7.4; %? pH you want | | 1 to 13
total = 50; %? Total strength | mmol/L | 1 to 1000
r = 10^(want - pKa);
base = total*r/(1 + r) %= Base form | mmol/L
acid = total - base %= Acid form | mmol/L
! base 30.66

# chemistry | advanced | Titration curve | Add base to a weak acid, drop by drop
C = 0.1; %? Acid strength | mol/L | 0.001 to 2
Va = 25; %? Acid volume | mL | 1 to 200
Cb = 0.1; %? Base strength | mol/L | 0.001 to 2
pKa = 4.76; %? pKa | | 0 to 11
function p = level(Vb, C, Va, Cb, K)
  V = Va + Vb;  a = C*Va/V;  b = Cb*Vb/V;
  p = fzero(@(p) 10^(-p) + b - 1e-14/10^(-p) - a*K/(K + 10^(-p)), [-1 15]);
end
K = 10^(-pKa);
even = C*Va/Cb %= Acid used up at | mL
at_even = level(even, C, Va, Cb, K) %= pH there
x = linspace(0, 2*even, 160);
plot(x, arrayfun(@(v) level(v, C, Va, Cb, K), x))
title('pH as you add base')
xlabel('Base added, mL')
ylabel('pH')
play(5)
! at_even 8.73

# chemistry | common | How fast a reaction speeds up with heat | The Arrhenius law
$ k_2=k_1\,e^{\frac{E_a}{R}\left(\frac1{T_1}-\frac1{T_2}\right)}
Ea = 50; %? Activation energy | kJ/mol | 5 to 300
T1 = 25; %? From | °C | -50 to 500
T2 = 35; %? To | °C | -50 to 500
faster = exp(Ea*1000/8.314463*(1/(T1 + 273.15) - 1/(T2 + 273.15))) %= Faster by | times
x = linspace(T1 - 20, T2 + 60, 200);
plot(x, exp(Ea*1000/8.314463*(1/(T1 + 273.15) - 1./(x + 273.15))))
title('Speed of the reaction')
xlabel('°C')
ylabel('Times the first speed')
! faster 1.924

# chemistry,physics,environment | common | Decay and half-life | What is left after a time
$ N=N_0\,2^{-t/T_{1/2}}
start = 100; %? Amount at the start | any unit | 0.001 to 1000000
half = 8.02; %? Half-life, iodine-131 is 8.02 days | days | 0.001 to 100000
time = 24; %? Time | days | 0 to 1000000
left = start*2^(-time/half) %= Left | same unit
x = linspace(0, max(5*half, time), 200);
plot(x, start*2.^(-x/half))
title('What is left')
xlabel('Days')
play(5)
! left 12.565

# chemistry | common | Will it react by itself? | Free energy and how far the reaction goes
$ \Delta G=\Delta H-T\Delta S=-RT\ln K
dH = -92.2; %? Heat, ΔH | kJ/mol | -2000 to 2000
dS = -198.7; %? Disorder, ΔS | J/mol K | -1000 to 1000
T = 25; %? Temperature | °C | -200 to 3000
G = dH - (T + 273.15)*dS/1000 %= Free energy | kJ/mol
K = exp(-G*1000/8.314463/(T + 273.15)) %= Balance constant, K
if G < 0
  says = 'Yes, though it may be slow' %= By itself?
else
  says = 'No, it needs a push' %= By itself?
end
flips = dH*1000/dS - 273.15 %= The answer changes at | °C
! G -32.96
! flips 190.9

# chemistry | common | Battery voltage | A cell with solutions of any strength
$ E=E^\circ-\frac{RT}{nF}\ln Q
E0 = 1.10; %? Standard voltage, zinc and copper is 1.10 | V | -3 to 6
n = 2; %? Electrons moved | electrons | 1 to 12
Q = 100; %? Products over starting materials | ratio | 0.0000001 to 10000000
T = 25; %? Temperature | °C | -50 to 300
E = E0 - 8.314463*(T + 273.15)/(n*96485.33)*log(Q) %= Voltage | V
! E 1.0408

# chemistry,biology | common | Strength from colour | How much light a solution soaks up
$ A=\varepsilon\,l\,c
A = 0.65; %? Absorbance | | 0.001 to 4
e_ = 6220; %? Molar absorption, NADH is 6220 | L/mol cm | 1 to 300000
l = 1; %? Path of the light | cm | 0.01 to 10
c = A/(e_*l)*1e6 %= Strength | µmol/L
through = 100*10^(-A) %= Light that gets through | percent
! c 104.5

# chemistry,mathematics | advanced | One reaction feeding another | A turns to B, B turns to C. When is there most B?
$ A\xrightarrow{k_1}B\xrightarrow{k_2}C
k1 = 0.5; %? Speed of the first | per minute | 0.001 to 10
k2 = 0.2; %? Speed of the second | per minute | 0.001 to 10
[t, y] = ode45(@(t, y) [-k1*y(1); k1*y(1) - k2*y(2); k2*y(2)], linspace(0, 6/min(k1, k2), 400), [1; 0; 0]);
plot(t, 100*y)
legend('A', 'B', 'C')
title('What is in the flask')
xlabel('Minutes')
ylabel('Percent')
play(6)
[most, i] = max(y(:, 2));
best = t(i) %= Most B at | minutes
yield_ = 100*most %= Share of B then | percent
! best 3.054 2
! yield_ 54.29

# astronomy,physics | common | How long is a year there? | Distance from the star and length of the year
$ T^2=\frac{4\pi^2}{GM}a^3
a = 1.524; %? Distance, Mars is 1.524 | Earth distances | 0.01 to 100
M = 1; %? Weight of the star | Suns | 0.05 to 50
T = sqrt(a^3/M) %= Its year | Earth years
days = T*365.25 %= Its year | days
speed = 29.78*sqrt(M/a) %= Speed | km/s
! T 1.8814

# astronomy,physics | common | Fly an orbit | Pick a height and a speed. Too slow falls, too fast escapes
$ v^2=GM\left(\frac2r-\frac1a\right)
height = 400; %? Height | km | 150 to 50000
speed = 9; %? Sideways speed | km/s | 1 to 14
G = 398600;  R = 6371;  r = R + height;
round_ = sqrt(G/r) %= Speed for a circle | km/s
escape = sqrt(2*G/r) %= Speed to escape | km/s
a = 1/(2/r - speed^2/G);
T = 20000;
if a > 0
  T = 2*pi*sqrt(a^3/G);
  hours = T/3600 %= Once around takes | hours
end
[t, y] = ode45(@(t, y) [y(3); y(4); -G*y(1)/hypot(y(1), y(2))^3; -G*y(2)/hypot(y(1), y(2))^3], linspace(0, min(T, 200000), 600), [r; 0; 0; speed]);
d = hypot(y(:, 1), y(:, 2));
hit = find(d < R, 1);
if numel(hit) > 0
  y = y(1:hit, :);
  end_ = 'Falls back to Earth' %= What happens
elseif speed >= escape
  end_ = 'Leaves for good' %= What happens
else
  end_ = 'Stays in orbit' %= What happens
end
q = linspace(0, 2*pi, 120);
plot(y(:, 1)/1000, y(:, 2)/1000, R*cos(q)/1000, R*sin(q)/1000)
legend('Path', 'Earth')
title('The path')
xlabel('Thousand km')
ylabel('Thousand km')
axis equal
play(6)
! round_ 7.6726
! escape 10.851

# astronomy | common | Escape speed and weight on another world | Mass and size decide both
$ v=\sqrt{\frac{2GM}{R}},\quad g=\frac{GM}{R^2}
M = 0.1075; %? Mass, Mars is 0.1075 | Earths | 0.00001 to 400
R = 3389.5; %? Radius, Mars is 3390 | km | 1 to 100000
you = 70; %? Your mass | kg | 1 to 300
escape = sqrt(2*398600.4*M/R) %= Escape speed | km/s
g = 398600.4*M/R^2*1000 %= Gravity | m/s²
feels = you*g/9.81 %= On a scale you would show | kg
! escape 5.028
! g 3.73

# astronomy,physics | common | Colour and heat of a star | Hotter stars are bluer
$ \lambda_{max}=\frac{b}{T},\quad L=4\pi R^2\sigma T^4
T = 5772; %? Surface | K | 1000 to 50000
R = 1; %? Radius | Suns | 0.005 to 1500
peak = 2897772/T %= Brightest colour | nm
L = R^2*(T/5772)^4 %= Light | Suns
x = linspace(100, 3000, 300);
y = 1./(x.^5.*(exp(14387769./(x*T)) - 1));
plot(x, 100*y/max(y))
title('Light at each colour')
xlabel('Wavelength, nm (we see 380 to 750)')
ylabel('Percent of the peak')
! peak 502.04

# astronomy | common | How far is that star? | From its tiny shift as Earth goes round, or from its brightness
$ d=\frac1p,\quad m-M=5\log_{10}\frac{d}{10}
p = 379.2; %? Shift, Sirius is 379.2 | thousandths of an arc second | 0.01 to 800
m = -1.46; %? Brightness in our sky | magnitude | -30 to 30
d = 1000/p %= Distance | parsecs
ly = d*3.26156 %= Distance | light years
M = m - 5*log10(d/10) %= Real brightness | magnitude
! ly 8.601
! M 1.434

# astronomy | common | Rocket equation | Fuel needed to change speed
$ \Delta v=v_e\ln\frac{m_0}{m_1}
ve = 4.4; %? Speed of the exhaust | km/s | 1 to 50
full = 100; %? Mass with fuel | tonnes | 0.01 to 5000
empty = 20; %? Mass without fuel | tonnes | 0.005 to 5000
dv = ve*log(full/empty) %= Change in speed | km/s
low = 9.4;
fuel = 100*(1 - exp(-low/ve)) %= Fuel to reach low orbit in one stage | percent of its mass
! dv 7.0815

# astronomy,data | common | A planet crossing its star | The dip in the light gives the planet’s size
$ \text{dip}=\left(\frac{R_p}{R_*}\right)^2
Rp = 11.2; %? Planet’s radius, Jupiter is 11.2 | Earths | 0.3 to 25
Rs = 1; %? Star’s radius | Suns | 0.08 to 10
year = 4; %? Its year | days | 0.3 to 1000
b = 0.2; %? How far off the middle it crosses | of the star’s radius | 0 to 0.99
k = Rp*6371/(Rs*695700);
dip = 100*k^2 %= Light lost | percent
a = (Rs*(year/365.25)^2)^(1/3)*149597871/(Rs*695700);
long = year*24/pi*asin(sqrt((1 + k)^2 - b^2)/a) %= Crossing lasts | hours
x = linspace(-long, long, 300);
z = sqrt(b^2 + (2*x/long*sqrt((1 + k)^2 - b^2)).^2);
light = 100*ones(size(z));
light(z < 1 - k) = 100 - dip;
part = z >= 1 - k & z < 1 + k;
light(part) = 100 - dip*(1 + k - z(part))/(2*k);
plot(x, light)
title('The star’s light')
xlabel('Hours from the middle')
ylabel('Percent')
play(5)
! dip 1.052

# astronomy | common | Where could water be liquid? | The comfortable zone around a star
$ d=\sqrt{L/S}
L = 1; %? Light of the star | Suns | 0.0001 to 100
shine = 30; %? Light the planet reflects | percent | 0 to 90
near = sqrt(L/1.107) %= Zone starts at | Earth distances
far = sqrt(L/0.356) %= Zone ends at | Earth distances
x = linspace(near*0.5, far*1.5, 200);
plot(x, 278.6*L^0.25*(1 - shine/100)^0.25./sqrt(x) - 273.15)
title('Warmth with no air')
xlabel('Earth distances')
ylabel('°C')
bare = 278.6*(1 - 0.3)^0.25 - 273.15;
! near 0.950
! bare -18.3 1

# astronomy,physics | advanced | Distance in a growing universe | From redshift to distance and look-back time
$ D_C=\frac{c}{H_0}\int_0^z\frac{dz'}{\sqrt{\Omega_m(1+z')^3+1-\Omega_m}}
z = 1; %? Redshift | | 0.001 to 20
H = 67.7; %? Growth today, H₀ | km/s per Mpc | 50 to 90
Om = 0.31; %? Matter | share of everything | 0.05 to 1
f = @(x) 1/sqrt(Om*(1 + x)^3 + 1 - Om);
D = 299792.458/H*integral(f, 0, z) %= Distance now | Mpc
Gly = D*3.26156/1000 %= Distance now | billion light years
back = 977.8/H*integral(@(x) f(x)/(1 + x), 0, z) %= The light left | billion years ago
bright = D*(1 + z) %= Distance for brightness | Mpc
x = linspace(0.01, 10, 80);
plot(x, arrayfun(@(q) 977.8/H*integral(@(s) f(s)/(1 + s), 0, q), x))
title('Looking back in time')
xlabel('Redshift')
ylabel('Billion years ago')
! D 3395 0.7
! back 7.93 0.7

# astronomy,physics | common | Black hole size | How small a mass must be crushed
$ r_s=\frac{2GM}{c^2}
M = 10; %? Mass | Suns | 0.000001 to 10000000000
r = 2.95325*M %= Radius | km
spin = 4*pi*sqrt(6)*3*M*1.476625/299792.458*1000 %= Closest steady orbit takes | thousandths of a second
! r 29.5325
! spin 4.55 1

# astronomy | common | Smallest thing a telescope can see | Bigger mirrors split finer detail
$ \theta=1.22\frac{\lambda}{D}
D = 2400; %? Width of the mirror, Hubble is 2400 | mm | 10 to 40000
nm = 550; %? Colour of the light | nm | 100 to 30000
t = 1.22*nm*1e-6/D*206265 %= Smallest angle | arc seconds
moon = t/206265*384400000 %= On the Moon that is | m
! t 0.0577 0.5

# astronomy,physics,mathematics | advanced | Three stars chasing in an 8 | A real answer to the three-body problem, found in 1993
nudge = 0; %? Push one star off its path | percent | 0 to 10
long = 12.65; %? How long to watch | time units | 3 to 40
function d = pull(y)
  d = zeros(12, 1);  d(1:6) = y(7:12);
  for i = 1:3
    for j = 1:3
      if i ~= j
        q = y(2*j-1:2*j) - y(2*i-1:2*i);
        d(5 + 2*i:6 + 2*i) = d(5 + 2*i:6 + 2*i) + q/norm(q)^3;
      end
    end
  end
end
vx = 0.93240737;  vy = 0.86473146;
s = [0.97000436; -0.24308753; -0.97000436; 0.24308753; 0; 0; vx/2; vy/2; vx/2; vy/2; -vx*(1 + nudge/100); -vy];
[t, y] = ode45(@(t, y) pull(y), linspace(0, long, 600), s);
plot(y(:, 1), y(:, 2), y(:, 3), y(:, 4), y(:, 5), y(:, 6))
legend('First star', 'Second star', 'Third star')
title('Three stars')
axis equal
play(8)
size_ = max(y(:, 1)) %= Farthest from the middle
! size_ 1.08 1
`;
