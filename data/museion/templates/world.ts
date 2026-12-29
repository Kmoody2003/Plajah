export default String.raw`
# mathematics | common | Solve a quadratic | Where a curve crosses zero
$ x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}
a = 1; %? a | | -100 to 100
b = -3; %? b | | -1000 to 1000
c = -10; %? c | | -1000 to 1000
D = b^2 - 4*a*c;
if a == 0
  one = -c/b %= The answer
elseif D >= 0
  one = (-b + sqrt(D))/(2*a) %= First answer
  two = (-b - sqrt(D))/(2*a) %= Second answer
else
  one = 'It never crosses zero' %= Answer
end
if a ~= 0
  m = -b/(2*a);  w = max(3, sqrt(abs(D))/abs(a));
  x = linspace(m - w, m + w, 200);
  plot(x, a*x.^2 + b*x + c, [m - w, m + w], [0 0])
  legend('The curve', 'Zero')
  title('The curve')
end
! one 5
! two -2

# mathematics,data,history | common | Money or anything that grows by a share | Growth on top of growth
$ A=P\left(1+\frac rn\right)^{nt}+\text{added}
P = 1000; %? Start | any unit | 0 to 10000000
r = 5; %? Growth in a year | percent | -20 to 50
years = 20; %? Time | years | 1 to 100
add = 0; %? Added each month | same unit | 0 to 100000
n = years*12;  g = r/1200;
k = 0:n;
if g == 0
  y = P + add*k;
else
  y = P*(1 + g).^k + add*((1 + g).^k - 1)/g;
end
end_ = y(end) %= At the end | same unit
put = P + add*n %= Put in | same unit
double_ = log(2)/log(1 + g)/12 %= Doubles in | years
plot(k/12, y)
title('Growth')
xlabel('Years')
! end_ 2712.6

# mathematics,engineering,architecture | common | Solve a triangle | Three sides give everything else
$ \cos C=\frac{a^2+b^2-c^2}{2ab}
a = 3; %? Side a | any unit | 0.001 to 100000
b = 4; %? Side b | same unit | 0.001 to 100000
c = 5; %? Side c | same unit | 0.001 to 100000
if a + b > c & a + c > b & b + c > a
  A = acosd((b^2 + c^2 - a^2)/(2*b*c)) %= Angle across from a | degrees
  B = acosd((a^2 + c^2 - b^2)/(2*a*c)) %= Angle across from b | degrees
  C = 180 - A - B %= Angle across from c | degrees
  s = (a + b + c)/2;
  area = sqrt(s*(s - a)*(s - b)*(s - c)) %= Area | square units
  plot([0 c b*cosd(A) 0], [0 0 b*sind(A) 0])
  axis equal
  title('The triangle')
else
  area = 'These sides don’t meet' %= Result
end
! area 6
! C 90

# mathematics,physics,engineering | common | Build a square wave from smooth ones | Any repeating shape is a sum of waves
$ f(x)=\frac4\pi\sum_{k\ odd}\frac{\sin kx}{k}
terms = 5; %? Waves to add | waves | 1 to 100
x = linspace(0, 4*pi, 700);
y = zeros(size(x));
for k = 1:2:2*terms - 1
  y = y + 4/pi*sin(k*x)/k;
end
plot(x, y, x, sign(sin(x)))
legend('Sum', 'Square wave')
title('Waves added together')
over = 100*(max(y) - 1) %= Goes past the top by | percent
mid = interp1(x, y, pi/2);
! mid 1.063 0.5

# mathematics,data | common | Find pi by throwing darts | Chance gives the answer, slowly
$ \pi\approx4\frac{\text{inside}}{\text{thrown}}
n = 5000; %? Darts | darts | 10 to 200000
seed = 1; %? Throw again with another number | | 1 to 1000
rng(seed);
x = 2*rand(1, n) - 1;  y = 2*rand(1, n) - 1;
in = x.^2 + y.^2 <= 1;
guess = 4*mean(in) %= Pi is about
usual = 1.642/sqrt(n) %= Usually off by
k = unique(round(logspace(0, log10(n), 300)));
c = 4*cumsum(in)./(1:n);
plot(k, c(k), [1 n], [pi pi])
legend('Guess', 'Pi')
title('Closing in on pi')
xlabel('Darts')
play(5)
! guess 3.14 2

# mathematics,physics | advanced | The butterfly that isn’t weather | Lorenz’s equations, where chaos was found
$ \dot x=\sigma(y-x),\ \dot y=x(\rho-z)-y,\ \dot z=xy-\beta z
s = 10; %? σ | | 1 to 30
r = 28; %? ρ | | 0.5 to 100
b = 2.667; %? β | | 0.5 to 6
[t, y] = ode45(@(t, y) [s*(y(2) - y(1)); y(1)*(r - y(3)) - y(2); y(1)*y(2) - b*y(3)], linspace(0, 40, 4000), [1; 1; 1]);
plot(y(:, 1), y(:, 3))
title('The path')
xlabel('x')
ylabel('z')
play(12)
top = max(y(:, 3)) %= Highest z
! top 47.5 4

# mathematics,biology | advanced | From order to chaos | One tiny formula that does everything
$ x_{n+1}=rx_n(1-x_n)
r = 3.5; %? r | | 0.5 to 4
x0 = 0.2; %? Start | | 0.01 to 0.99
n = 60; %? Steps | steps | 10 to 400
x = zeros(1, n);  x(1) = x0;
for k = 2:n
  x(k) = r*x(k-1)*(1 - x(k-1));
end
plot(1:n, x)
title('Step by step')
xlabel('Step')
play(6)
z = x0;
for k = 1:3000
  z = r*z*(1 - z);
end
seen = zeros(1, 64);
for k = 1:64
  z = r*z*(1 - z);  seen(k) = round(z, 5);
end
u = numel(unique(seen));
if u > 32
  ends = 'Chaos: it never repeats' %= In the end
else
  ends = u %= In the end it moves between this many values
end
! u 4

# mathematics,engineering,cs | common | Solve many equations at once | Any number of unknowns
$ Ax=b
A = [4 -1 0; -1 4 -1; 0 -1 4];
b = [2 6 2]; %? Right-hand sides | | list
x = (A \ b')' %= The unknowns
check_ = norm(A*x' - b') %= Left over
first = x(1);
! first 1

# mathematics,physics,engineering | common | Area under any curve | Write the curve, pick the ends
$ \int_a^bf(x)\,dx
a = 0; %? From | | -1000 to 1000
b = 3.14159; %? To | | -1000 to 1000
f = @(x) sin(x);
% Change the line above to your curve, such as @(x) x.^2 + 1
area = integral(f, a, b) %= Area
slope = (f(b + 1e-5) - f(b - 1e-5))/2e-5 %= Slope at the end
x = linspace(a, b, 200);
plot(x, f(x))
title('The curve')
! area 2

# data,biology,chemistry | common | Average and how sure you can be | The range that likely holds the real average
$ \bar x\pm t_{95}\frac{s}{\sqrt n}
x = [5.1 4.9 5.6 5.8 6.0 5.4 5.5 5.2]; %? Your readings | any unit | list
sure = 95; %? How sure | percent | 50 to 99.9
n = numel(x);
m = mean(x) %= Average
s = std(x) %= Spread
e_ = t_inv_2t(1 - sure/100, n - 1)*s/sqrt(n);
low = m - e_ %= Real average, from
high = m + e_ %= to
bar(1:n, x)
title('Your readings')
! m 5.4375
! s 0.3662

# data,biology,neuroscience | common | Are two groups different? | Welch’s t-test, which doesn’t need equal spreads
$ t=\frac{\bar a-\bar b}{\sqrt{s_a^2/n_a+s_b^2/n_b}}
a = [27.5 21.0 19.0 23.6 17.0 17.9 16.9 20.1 21.9 22.6 23.1 19.6 19.0 21.7 21.4]; %? First group | any unit | list
b = [27.1 22.0 20.8 23.4 23.4 23.5 25.8 22.0 24.8 20.2 21.9 22.1 22.9 30.5 24.0]; %? Second group | same unit | list
na = numel(a);  nb = numel(b);  va = var(a)/na;  vb = var(b)/nb;
t = (mean(a) - mean(b))/sqrt(va + vb) %= t
df = (va + vb)^2/(va^2/(na - 1) + vb^2/(nb - 1)) %= Degrees of freedom
q = betainc_(df, t);
function p = betainc_(df, t)
  g = exp(gammaln((df + 1)/2) - gammaln(df/2))/sqrt(df*pi);
  p = 1 - 2*g*integral(@(x) (1 + x^2/df)^(-(df + 1)/2), 0, abs(t));
end
chance = 100*q %= Chance of this gap by luck alone | percent
size_ = (mean(a) - mean(b))/sqrt((var(a) + var(b))/2) %= Size of the gap, Cohen’s d
bar([1 2], [mean(a) mean(b)])
title('The two averages')
! t -2.8 3
! chance 0.95 12

# data,biology,history | common | Do two things go together? | Chi-square test on a table of counts
$ \chi^2=\sum\frac{(O-E)^2}{E}
top = [30 20]; %? First row of counts | counts | list
low = [15 35]; %? Second row of counts | counts | list
O = [top; low];
E = sum(O, 2)*sum(O, 1)/sum(sum(O));
X = sum(sum((O - E).^2./E)) %= Chi-square
df = (size(O, 1) - 1)*(size(O, 2) - 1);
chance = 100*chisq_dist_rt(X, df) %= Chance of this by luck alone | percent
link_ = sqrt(X/sum(sum(O))/(min(size(O)) - 1)) %= Strength of the link, 0 to 1
! X 9.0909
! chance 0.2569

# data,chemistry,engineering | common | Fit a line | The best line, how strong it is, and what it predicts
$ y=ax+b
x = [1 2 3 4 5 6 7 8]; %? x | any unit | list
y = [2.1 2.9 4.2 4.8 6.3 6.6 8.1 8.7]; %? y | any unit | list
at = 10; %? Predict at x | same unit | -100000 to 100000
p = polyfit(x, y, 1);
slope = p(1) %= Slope
start = p(2) %= At zero
r = corr(x, y);
strong = 100*r^2 %= Explained by the line | percent
guess = polyval(p, at) %= Prediction
scatter(x, y)
hold on
plot([min(x) max(max(x), at)], polyval(p, [min(x) max(max(x), at)]))
legend('Your readings', 'Line')
title('Best line')
! slope 0.9631 0.2

# data,biology,neuroscience | common | How many people do I need? | Before a study, to find a gap of a given size
$ n=\frac{2(z_{1-\alpha/2}+z_{power})^2}{d^2}
d = 0.5; %? Size of the gap: 0.2 small, 0.5 medium, 0.8 large | | 0.05 to 3
power = 80; %? Chance to find it if it is real | percent | 50 to 99
risk = 5; %? Chance to be fooled by luck | percent | 0.1 to 20
z = norm_s_inv(1 - risk/200) + norm_s_inv(power/100);
n = ceil(2*(z/d)^2) %= In each group, at least | people
x = linspace(0.1, 1.5, 100);
plot(x, 2*(z./x).^2)
title('Small gaps need many people')
xlabel('Size of the gap')
ylabel('People in each group')
! n 63

# data,biology | common | What a positive test means | When something is rare, many positives are wrong
$ P(A\mid+)=\frac{P(+\mid A)P(A)}{P(+)}
rare = 1; %? People who have it | percent | 0.001 to 99
finds = 90; %? Finds it when it is there | percent | 1 to 100
clear_ = 95; %? Says no when it isn’t | percent | 1 to 100
a = rare*finds;  b = (100 - rare)*(100 - clear_);
real = 100*a/(a + b) %= A positive is real | percent
miss = 100*rare*(100 - finds)/(rare*(100 - finds) + (100 - rare)*clear_) %= A negative is wrong | percent
x = linspace(0.1, 50, 200);
plot(x, 100*x*finds./(x*finds + (100 - x)*(100 - clear_)))
title('How far to trust a positive')
xlabel('People who have it, percent')
ylabel('Positives that are real, percent')
! real 15.385

# data,cs | common | Which version works better? | A and B compared
$ z=\frac{p_B-p_A}{\sqrt{p(1-p)(1/n_A+1/n_B)}}
nA = 5000; %? People who saw A | people | 10 to 100000000
yA = 250; %? Of those, said yes | people | 0 to 100000000
nB = 5000; %? People who saw B | people | 10 to 100000000
yB = 300; %? Of those, said yes | people | 0 to 100000000
pA = yA/nA;  pB = yB/nB;  p = (yA + yB)/(nA + nB);
if p <= 0 | p >= 1 | pA > 1 | pB > 1
  chance = 'Check the counts: some, but not all, must say yes' %= Result
else
  better = 100*(pB/pA - 1) %= B does better by | percent
  z = (pB - pA)/sqrt(p*(1 - p)*(1/nA + 1/nB));
  chance = 200*(1 - norm_s_dist(abs(z), 1)) %= Chance of this gap by luck alone | percent
end
! better 20
! chance 2.83 1

# data,mathematics | advanced | How sure, with no formula | Draw from your own readings again and again (the bootstrap)
x = [12 15 9 22 14 48 11 13 17 10 16 12]; %? Your readings | any unit | list
what = 'median'; %? Find the | median, average
times_ = 2000; %? Draws | draws | 100 to 5000
rng(2);  n = numel(x);  b = zeros(1, times_);
for k = 1:times_
  s = x(randi(n, 1, n));
  if what == 'median'
    b(k) = median(s);
  else
    b(k) = mean(s);
  end
end
low = prctile(b, 2.5) %= 95% likely, from
high = prctile(b, 97.5) %= to
histogram(b, 20)
title('All the draws')
mid = median(x) %= Your median
! mid 13.5

# data,engineering,physics,neuroscience | advanced | Find the rhythms hidden in noise | Splits readings into their frequencies
rate = 200; %? Readings | per second | 10 to 10000
f1 = 12; %? First hidden rhythm | per second | 1 to 2000
f2 = 31; %? Second hidden rhythm | per second | 1 to 2000
noise = 1; %? Noise | | 0 to 5
% Put your own readings in x to use it for real.
rng(4);  t = (0:1999)/rate;
x = sin(2*pi*f1*t) + 0.6*sin(2*pi*f2*t) + noise*randn(1, 2000);
plot(t(1:200), x(1:200))
title('The readings')
xlabel('Seconds')
[f, a] = spectrum(x, rate);
plot(f, a)
title('The rhythms')
xlabel('Per second')
[big, i] = max(a);
found = f(i) %= Strongest rhythm | per second
! found 12

# earth,physics | common | Energy of an earthquake | Each step in magnitude is 32 times the energy
$ \log_{10}E=1.5M+4.8
M = 7; %? Magnitude | | 0 to 9.5
other = 5; %? Compare with | | 0 to 9.5
E = 10^(1.5*M + 4.8) %= Energy | J
tnt = E/4.184e9 %= The same as | tonnes of TNT
times_ = 10^(1.5*(M - other)) %= Energy of the other, times
! times_ 1000

# earth,physics | common | How far away was the earthquake? | From the wait between the first two waves
$ d=\frac{t_S-t_P}{1/v_S-1/v_P}
wait_ = 24; %? Seconds between the waves | seconds | 0.5 to 700
vp = 6; %? Speed of the first wave | km/s | 3 to 14
vs = 3.5; %? Speed of the second wave | km/s | 1 to 8
if vp > vs
  d = wait_/(1/vs - 1/vp) %= Distance | km
  ago = d/vp %= It began before the first wave by | seconds
end
! d 201.6

# earth,environment,engineering | common | How fast a river runs | Speed and flow from its shape and slope
$ v=\frac1nR^{2/3}\sqrt S
wide = 10; %? Width | m | 0.1 to 5000
deep = 1.5; %? Depth | m | 0.01 to 100
slope = 1; %? Drop in each kilometre | m | 0.01 to 100
n = 0.035; %? Roughness, a natural stream is 0.035 | | 0.01 to 0.2
R = wide*deep/(wide + 2*deep);
v = R^(2/3)*sqrt(slope/1000)/n %= Speed | m/s
Q = v*wide*deep %= Flow | m³ a second
x = linspace(0.05, deep*2, 150);
plot(x, (wide*x./(wide + 2*x)).^(2/3)*sqrt(slope/1000)/n*wide.*x)
title('Flow at each depth')
xlabel('Depth, m')
ylabel('m³ a second')
! v 0.994

# earth | common | How deep are a mountain’s roots? | Light rock floats on heavier rock below
$ r=h\,\frac{\rho_c}{\rho_m-\rho_c}
h = 5; %? Height of the mountains | km | 0.1 to 9
c = 2800; %? Crust | kg/m³ | 2500 to 3000
m = 3300; %? Rock below | kg/m³ | 3100 to 3500
root = h*c/(m - c) %= Root below | km
rises = 100*c/m %= Wear off 100 m and it rises again by | m
! root 28

# earth | common | Heat and pressure below ground | How hot and squeezed rock is at a depth
deep = 10; %? Depth | km | 0.1 to 60
warm = 25; %? Gets warmer by | °C each km | 5 to 100
top = 15; %? At the surface | °C | -30 to 40
T = top + warm*deep %= Temperature | °C
P = 2750*9.81*deep*1000/1e6 %= Pressure | MPa
! T 265
! P 269.8

# earth,engineering | common | Will the hillside slip? | Strength of the soil against the pull of its weight
$ F=\frac{c+(\gamma z\cos^2\beta-u)\tan\phi}{\gamma z\sin\beta\cos\beta}
c = 5; %? Stickiness of the soil | kPa | 0 to 200
phi = 30; %? Friction angle | degrees | 1 to 45
slope = 25; %? Slope | degrees | 1 to 70
z = 3; %? Depth of the slip | m | 0.5 to 30
wet = 0; %? Depth soaked | share | 0 to 1
g = 19;
s = g*z*sind(slope)*cosd(slope);
F = (c + (g*z - 9.81*wet*z)*cosd(slope)^2*tand(phi))/s %= Safety factor
soaked = (c + (g*z - 9.81*z)*cosd(slope)^2*tand(phi))/s %= After heavy rain
if F < 1
  says = 'Likely to slip' %= Result
elseif F < 1.3
  says = 'Close to slipping' %= Result
else
  says = 'Steady for now' %= Result
end
! F 1.467

# earth,history | common | Where was this land long ago? | Plates move about as fast as nails grow
speed = 2.5; %? Speed of the plate | cm a year | 0.1 to 20
years = 180; %? Time | million years | 0.01 to 1000
km = speed*years*10 %= Moved | km
back = 5000/(speed*10) %= To open an ocean 5,000 km wide | million years
! km 4500

# earth,environment | advanced | How a landscape wears down | A sharp cliff softens over thousands of years
$ \frac{\partial z}{\partial t}=D\frac{\partial^2z}{\partial x^2}
high = 5; %? Height of the step | m | 0.5 to 100
D = 0.001; %? How easily soil creeps | m² a year | 0.0001 to 0.1
years = 20000; %? Time | years | 100 to 1000000
x = linspace(-30, 30, 160)';
t = linspace(years/72, years, 72);
animate(x, high/2*(1 + erf(x./(2*sqrt(D*t)))), 6)
title('The slope, as time passes')
xlabel('Metres')
ylabel('Metres')
steep = atan(high/(2*sqrt(pi*D*years)))*180/pi %= Steepest slope at the end | degrees
! steep 17.5 1

# environment,earth,physics | common | Warming from carbon dioxide | How much more heat stays, and how warm it gets
$ \Delta F=5.35\ln\frac{C}{C_0}
C = 560; %? Carbon dioxide now | parts per million | 180 to 2000
C0 = 280; %? Before | parts per million | 180 to 2000
S = 3; %? Warming for each doubling | °C | 1.5 to 6
F = 5.35*log(C/C0) %= Extra heat kept | W/m²
T = S*log2(C/C0) %= Warming in the end | °C
x = linspace(200, 1200, 200);
plot(x, S*log2(x/C0))
title('Warming in the end')
xlabel('Carbon dioxide, parts per million')
ylabel('°C')
! F 3.708

# environment,astronomy,physics | common | Why Earth isn’t frozen | Sunlight in, heat out, and what the air holds back
$ T=\left(\frac{S(1-\alpha)}{4\sigma}\right)^{1/4}
S = 1361; %? Sunlight | W/m² | 10 to 10000
a = 0.3; %? Light sent back | share | 0 to 0.95
air = 0.78; %? Heat the air holds back | share | 0 to 0.99
bare = (S*(1 - a)/(4*5.670374e-8))^0.25 - 273.15 %= With no air | °C
warm = (S*(1 - a)/(4*5.670374e-8*(1 - air/2)))^0.25 - 273.15 %= With air | °C
! bare -18.6 1
! warm 15 5

# environment,engineering,physics | common | Power from the wind | Twice the wind gives eight times the power
$ P=\tfrac12\rho Av^3C_p
d = 100; %? Width of the blades | m | 0.5 to 250
v = 10; %? Wind | m/s | 1 to 30
Cp = 0.42; %? Share caught, never more than 0.593 | share | 0.05 to 0.593
P = 0.5*1.225*pi*d^2/4*v^3*Cp/1e6 %= Power | MW
homes = P*1000/1.2 %= Enough for about | homes
x = linspace(0, 15, 100);
plot(x, 0.5*1.225*pi*d^2/4*x.^3*Cp/1e6)
title('Power')
xlabel('Wind, m/s')
ylabel('MW')
! P 2.0205

# environment,engineering | common | Power from a solar roof | What the panels make in a year
A = 20; %? Panels | m² | 0.5 to 100000
good = 21; %? Efficiency | percent | 5 to 45
sun = 4.5; %? Full sun hours a day | hours | 0.5 to 8
loss = 15; %? Lost in wires and dirt | percent | 0 to 60
grid_ = 0.4; %? Carbon from your grid | kg for each kWh | 0 to 1.2
top = A*good/100 %= Top power | kW
year = top*sun*365*(1 - loss/100) %= In a year | kWh
saved = year*grid_/1000 %= Carbon dioxide saved | tonnes a year
! year 5863.7

# environment,biology,data | common | How varied is life here? | Counts of each kind turned into one number
$ H=-\sum p_i\ln p_i
counts = [34 22 15 9 6 3 1]; %? How many of each kind | counts | list
p = counts/sum(counts);
kinds = numel(counts) %= Kinds
H = -sum(p.*log(p)) %= Shannon index
simple = 1 - sum(p.^2) %= Chance that two are different, Simpson
even = 100*H/log(kinds) %= How evenly shared | percent
like = exp(H) %= The same as this many equal kinds
bar(1:kinds, counts)
title('What you counted')
! H 1.588 0.6

# environment,biology | common | Bigger places hold more kinds | And what is lost when a forest is cut
$ S=cA^z
S = 200; %? Kinds now | kinds | 1 to 1000000
left = 10; %? Land that stays wild | percent | 0.1 to 100
z = 0.25; %? How strongly area matters | | 0.05 to 0.5
stay = S*(left/100)^z %= Kinds that can stay | kinds
gone = 100*(1 - (left/100)^z) %= Lost in time | percent
x = linspace(1, 100, 200);
plot(x, 100*(x/100).^z)
title('Kinds that can stay')
xlabel('Land left, percent')
ylabel('Percent')
! gone 43.77

# environment,biology,chemistry | advanced | A river after a spill | Oxygen falls, then comes back downstream
$ D=\frac{k_dL_0}{k_a-k_d}\left(e^{-k_dt}-e^{-k_at}\right)+D_0e^{-k_at}
L0 = 20; %? Waste | mg per litre of oxygen need | 0.1 to 500
kd = 0.3; %? How fast it rots | per day | 0.01 to 3
ka = 0.6; %? How fast air gets in | per day | 0.01 to 10
full = 9; %? Oxygen when full | mg per litre | 5 to 15
D0 = 1; %? Already missing | mg per litre | 0 to 10
speed = 20; %? The river flows | km a day | 0.5 to 200
t = linspace(0, 20, 400);
O = full - (kd*L0/(ka - kd)*(exp(-kd*t) - exp(-ka*t)) + D0*exp(-ka*t));
[low, i] = min(O);
worst = max(0, low) %= Least oxygen | mg per litre
where = t(i)*speed %= That is downstream by | km
plot(t*speed, max(0, O), [0 20*speed], [5 5])
legend('Oxygen', 'Fish need about this')
title('Oxygen in the river')
xlabel('Kilometres')
ylabel('mg per litre')
play(5)
when = t(i);
! when 2.14 2

# environment,chemistry | advanced | Smoke from a chimney | How much reaches the ground, and where
$ C=\frac{Q}{\pi u\sigma_y\sigma_z}e^{-H^2/2\sigma_z^2}
Q = 100; %? Sent out | grams a second | 0.01 to 10000
u = 5; %? Wind | m/s | 0.5 to 30
H = 60; %? Height of the smoke | m | 1 to 500
sky = 'usual day'; %? Weather | sunny and still, usual day, clear night
x = logspace(-1, 1.7, 300);
sy = 0.08*1000*x./sqrt(1 + 0.1*x);  sz = 0.06*1000*x./sqrt(1 + 1.5*x);
if sky == 'sunny and still'
  sy = 0.22*1000*x./sqrt(1 + 0.1*x);  sz = 0.2*1000*x;
elseif sky == 'clear night'
  sy = 0.04*1000*x./sqrt(1 + 0.1*x);  sz = 0.016*1000*x./(1 + 0.3*x);
end
C = Q./(pi*u*sy.*sz).*exp(-H^2./(2*sz.^2))*1e6;
[most, i] = max(C);
top = most %= Most at the ground | µg in each m³
far = x(i) %= That is downwind by | km
plot(x, C)
title('At the ground, straight downwind')
xlabel('Kilometres')
ylabel('µg in each m³')
! far 1.048 1

# environment,architecture | common | Rain running off a roof or a street | Peak flow, and what a tank would catch
$ Q=\frac{CiA}{360}
A = 0.5; %? Area | hectares | 0.001 to 1000
i = 50; %? Rain | mm an hour | 1 to 300
C = 0.9; %? Share that runs off, roofs are 0.9, grass 0.25 | share | 0.05 to 1
hours = 1; %? It lasts | hours | 0.1 to 48
Q = C*i*A/360*1000 %= Peak flow | litres a second
all_ = C*i*hours/1000*A*10000 %= In all | m³
! Q 62.5
! all_ 225

# history,astronomy | common | One day in ten calendars | What was the date to the people there?
y = 1066; %? Year (1 BCE is 0, 2 BCE is -1) | year | -4000 to 3000
m = 10; %? Month | month | 1 to 12
d = 14; %? Day | day | 1 to 31
cal = 'julian'; %? In the calendar | julian, gregorian, islamic
n = daynumber(y, m, d, cal);
all_ = calendars(n) %= The same day
now_ = daynumber(2026, 1, 1, 'gregorian');
ago = (now_ - n)/365.2425 %= Years before 2026 | years
! n 2110701

# history,data | common | How a population grew | Growth between two counts, and what it means
$ r=\left(\frac{P_2}{P_1}\right)^{1/t}-1
P1 = 300; %? First count | thousand people | 0.01 to 10000000
y1 = 1700; %? In the year | year | -5000 to 2100
P2 = 900; %? Second count | thousand people | 0.01 to 10000000
y2 = 1800; %? In the year | year | -5000 to 2100
at = 1750; %? Guess for the year | year | -5000 to 2100
r = 100*((P2/P1)^(1/(y2 - y1)) - 1) %= Grew each year by | percent
double_ = log(2)/log(1 + r/100) %= Doubled in | years
guess = P1*(1 + r/100)^(at - y1) %= In that year, about | thousand people
x = linspace(y1, y2, 100);
plot(x, P1*(1 + r/100).^(x - y1))
title('Population')
xlabel('Year')
ylabel('Thousand people')
! r 1.1047
! guess 519.6

# history,data,mathematics | common | What was that worth? | Turns an old price into one from another year
$ \text{worth}=\text{price}\times\frac{I_2}{I_1}
price_ = 100; %? The price then | any money | 0.01 to 1000000000
I1 = 24.1; %? Price index then, US 1950 is 24.1 | index | 0.001 to 100000
I2 = 313.7; %? Price index later, US 2024 is 313.7 | index | 0.001 to 100000
years = 74; %? Years between | years | 1 to 1000
worth = price_*I2/I1 %= The same as | same money
rate = 100*((I2/I1)^(1/years) - 1) %= Prices rose each year by | percent
! worth 1301.7

# history,data | common | How fairly was it shared? | Land, taxes or income in one number
$ G=\frac{2\sum i\,x_i}{n\sum x_i}-\frac{n+1}{n}
x = [2 3 5 8 12 20 50]; %? What each person or house had | any unit | list
x = sort(x);  n = numel(x);
G = 2*sum((1:n).*x)/(n*sum(x)) - (n + 1)/n %= Gini: 0 is equal, 1 is one owner
top = 100*x(end)/sum(x) %= The richest had | percent
plot(100*(0:n)/n, 100*[0 cumsum(x)]/sum(x), [0 100], [0 100])
legend('How it was', 'Equal shares')
title('Who had what')
xlabel('People, poorest first, percent')
ylabel('Share, percent')
axis equal
! G 0.52857

# history,networks | common | How fast could news travel? | Days for a message, by who carried it
km = 800; %? Distance | km | 1 to 30000
how = 'relay riders'; %? Carried by | walker, one rider, relay riders, sailing ship, steam train, telegraph
v = 30;
if how == 'one rider'
  v = 55;
elseif how == 'relay riders'
  v = 250;
elseif how == 'sailing ship'
  v = 180;
elseif how == 'steam train'
  v = 1000;
elseif how == 'telegraph'
  v = 1e8;
end
days = km/v %= Takes about | days
bar(1:5, km./[30 55 250 180 1000])
title('Days: walker, rider, relay, ship, train')
! days 3.2

# history,data,networks | common | How a new idea spread | Few at first, then everyone at once, then the last ones
$ p=\frac{1}{1+e^{-r(t-t_0)}}
begin = 1; %? Had it at the start | percent | 0.01 to 40
speed = 0.15; %? How fast it spread | per year | 0.005 to 2
years = 70; %? Time | years | 5 to 1000
mid = log(100/begin - 1)/speed %= Half had it after | years
t = linspace(0, years, 300);
plot(t, 100./(1 + exp(-speed*(t - mid))))
title('People who had it')
xlabel('Years')
ylabel('Percent')
play(5)
fast = log(81)/speed %= From 10% to 90% took | years
! mid 30.63

# history,data | advanced | How long did people live? | A life table from deaths at each age
from = [0 1 5 15 25 45 65]; %? Age groups start at | years | list
died = [250 120 60 70 150 180 170]; %? Deaths in each group | people | list
long = [diff(from) 15];
total = sum(died);
alive = total - [0 cumsum(died(1:end-1))];
lived = long.*(alive - died/2);
left = flip(cumsum(flip(lived)))./alive;
born = left(1) %= Average life, from birth | years
adult = from(4) + left(4) %= Those who reached 15 lived to about | years
plot(from, 100*alive/total)
title('Still alive')
xlabel('Age')
ylabel('Percent')
! alive(1) 1000

# history,architecture,archaeology | advanced | How many people built it? | Workers for a mound, wall or pyramid
V = 2600000; %? Size | m³ | 1 to 100000000
each = 0.5; %? One person builds in a day, with carrying | m³ | 0.05 to 5
days = 300; %? Work days in a year | days | 10 to 365
years = 20; %? Time | years | 0.1 to 500
need = V/each/days/years %= Builders at once | people
hour = V/(years*days*10) %= To place each hour, 10 hours a day | m³
fed = need*0.8/1000*days %= Grain each year, at 0.8 kg a day | tonnes
! need 866.7

# archaeology,data | advanced | Will a survey find the site? | Chance that test holes hit something buried
apart = 20; %? Distance between holes | m | 1 to 200
site = 15; %? Width of the site | m | 0.5 to 500
see = 70; %? Chance to notice it when you hit it | percent | 1 to 100
rng(1);
x = apart*rand(20000, 1);  y = apart*rand(20000, 1);
n = zeros(20000, 1);
reach = min(6, ceil(site/2/apart) + 1);
for i = -reach:reach
  for j = -reach:reach
    n = n + (hypot(x - i*apart, y - j*apart) <= site/2);
  end
end
hit = 100*mean(n > 0) %= A hole lands on it | percent
found = 100*mean(1 - (1 - see/100).^n) %= You find it | percent
! hit 44.18 2

# archaeology,physics,earth | common | How deep is it buried? | From the time a radar pulse takes to come back
$ d=\frac{ct}{2\sqrt{\varepsilon}}
ns = 30; %? Time for the echo | billionths of a second | 1 to 1000
soil = 'dry sand'; %? Ground | dry sand, wet sand, clay, limestone, ice
e_ = 4;
if soil == 'wet sand'
  e_ = 25;
elseif soil == 'clay'
  e_ = 15;
elseif soil == 'limestone'
  e_ = 7;
elseif soil == 'ice'
  e_ = 3.2;
end
deep = 0.299792*ns/(2*sqrt(e_)) %= Depth | m
! deep 2.248
`;
