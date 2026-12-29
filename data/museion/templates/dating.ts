// How old is it? Every method here shows its own arithmetic. ! lines are answers the tests check.
export default String.raw`
# archaeology,history,earth | common | Radiocarbon date to calendar years | For anything that was alive: wood, bone, seeds, cloth, charcoal
$ t_{lab} = -8033\,\ln F
age = 3000; %? Laboratory age | years BP | 0 to 50000
error = 30; %? Laboratory error | ± years | 10 to 600
where = 'northern hemisphere'; %? Where it lived | northern hemisphere, southern hemisphere, the sea
[y, p] = calibrate(age, error, where);
likely = datetext(y, p, 95.4) %= 95% likely to be from
closest = datetext(y, p, 68.3) %= 68% likely to be from
plot(1950 - y, 100*p)
title('How likely each year is')
xlabel('Year (below zero is BCE)')
ylabel('Percent per year')
first = daterange(y, p, 95.4);
oldest = first(1, 1);
! oldest 3329 0.05

# archaeology,chemistry | common | Carbon-14 left to laboratory age | Turns the share of carbon-14 a laboratory measures into an age
$ t_{lab} = -8033\,\ln F
F = 0.7; %? Share of carbon-14 left | fraction of modern | 0.002 to 1
dF = 0.003; %? Error in that share | ± fraction | 0.0002 to 0.02
age = -8033*log(F) %= Laboratory age | years BP
error = 8033*dF/F %= Error | ± years
x = 0:200:50000;
plot(x, 100*exp(-x/8033))
title('Carbon-14 left')
xlabel('Laboratory age, years')
ylabel('Percent')
! age 2865.2

# archaeology | common | Several radiocarbon dates on one thing | Checks that the dates agree, then joins them into one better date
$ \bar{t}=\frac{\sum t_i/\sigma_i^2}{\sum 1/\sigma_i^2},\quad T=\sum\frac{(t_i-\bar{t})^2}{\sigma_i^2}
ages = [3010 2985 3040]; %? Laboratory ages | years BP | list
errors = [30 35 40]; %? Errors | ± years | list
where = 'northern hemisphere'; %? Where it lived | northern hemisphere, southern hemisphere, the sea
w = 1./errors.^2;
joined = sum(w.*ages)/sum(w) %= Joined age | years BP
err = sqrt(1/sum(w)) %= Joined error | ± years
T = sum(w.*(ages - joined).^2) %= Disagreement
limit = chisq_inv_rt(0.05, numel(ages) - 1) %= Most disagreement chance allows
if T < limit
  verdict = 'Yes, they can be joined' %= Do they agree?
else
  verdict = 'No, they may be different things' %= Do they agree?
end
[y, p] = calibrate(joined, err, where);
likely = datetext(y, p, 95.4) %= 95% likely to be from
plot(1950 - y, 100*p)
title('The joined date')
xlabel('Year (below zero is BCE)')
ylabel('Percent per year')
! limit 5.991
! joined 3009.5

# archaeology,earth | advanced | Dates from layers in a known order | Uses which layer lay above which to sharpen every date
$ p(t\mid\text{data})\propto\prod_i L_i(t_i),\quad t_1>t_2>\dots
ages = [3060 3010 2950]; %? Ages, deepest layer first | years BP | list
errors = [35 35 35]; %? Errors | ± years | list
where = 'northern hemisphere'; %? Where it lived | northern hemisphere, southern hemisphere, the sea
[y, P] = dateorder(ages, errors, where);
for i = 1:numel(ages)
  fprintf('Layer %d, 95%% likely to be from\n%s\n', i, datetext(y, P(:, i), 95.4))
end
keep = sum(P, 2) > max(sum(P, 2))/1000;
plot(1950 - y(keep), 100*P(keep, :))
legend('Layer 1', 'Layer 2', 'Layer 3', 'Layer 4', 'Layer 5', 'Layer 6', 'Layer 7', 'Layer 8')
title('Each layer, deepest first')
xlabel('Year (below zero is BCE)')
ylabel('Percent per year')
area = trapz(y, P(:, 1));
! area 1

# archaeology | advanced | Radiocarbon dates along the rings of one timber | Matches the wiggles of the curve to date the last ring closely
$ p(t)\propto\prod_i \mathcal{N}(a_i;\,\mu(t+g_i),\,\sigma_i^2+\sigma(t+g_i)^2)
ages = [3085 3040 2990 2965]; %? Ages | years BP | list
errors = [20 20 20 20]; %? Errors | ± years | list
rings = [90 60 30 0]; %? Rings between each sample and the last ring | rings | list
where = 'northern hemisphere'; %? Where it grew | northern hemisphere, southern hemisphere
[y, p] = ringdate(ages, errors, rings, where);
likely = datetext(y, p, 95.4) %= The last ring grew
plot(1950 - y, 100*p)
title('Year of the last ring')
xlabel('Year (below zero is BCE)')
ylabel('Percent per year')
area = trapz(y, p);
! area 1

# archaeology,environment | common | Shells and other sea finds | Sea water holds old carbon, so sea life looks too old. This corrects it
$ t' = t_{lab}-\Delta R
age = 2500; %? Laboratory age | years BP | 700 to 45000
error = 30; %? Laboratory error | ± years | 10 to 400
local = 0; %? Local difference, ΔR | years | -400 to 1000
local_error = 40; %? Error in ΔR | ± years | 0 to 300
[y, p] = calibrate(age - local, sqrt(error^2 + local_error^2), 'marine');
likely = datetext(y, p, 95.4) %= 95% likely to be from
plot(1950 - y, 100*p)
title('How likely each year is')
xlabel('Year (below zero is BCE)')
ylabel('Percent per year')
area = trapz(y, p);
! area 1

# archaeology,chemistry | common | What a little contamination does | Shows how far newer or older carbon would move a radiocarbon date
$ F_{seen}=(1-c)F+c\,F_c
real = 30000; %? Real age | years BP | 500 to 50000
share = 1; %? Contamination | percent | 0 to 20
kind = 'new carbon'; %? What got in | new carbon, carbon with none left
Fc = 1;
if kind == 'carbon with none left'
  Fc = 0;
end
F = (1 - share/100)*exp(-real/8033) + share/100*Fc;
seen = -8033*log(F) %= The laboratory would report | years BP
wrong = seen - real %= Wrong by | years
x = 1000:500:50000;
plot(x, x, x, -8033*log((1 - share/100)*exp(-x/8033) + share/100*Fc))
legend('Real age', 'Reported age')
title('Real and reported age')
xlabel('Real age, years')
ylabel('Reported age, years')
! seen 27254 0.5

# archaeology,history | advanced | Many dates together | Adds up a whole region’s dates. Peaks can mean more people, or only a bend in the curve
$ S(t)=\frac1n\sum_i p_i(t)
ages = [4210 4150 4100 3980 3890 3870 3600 3520]; %? Ages | years BP | list
errors = [35]; %? Errors | ± years | list
where = 'northern hemisphere'; %? Where they lived | northern hemisphere, southern hemisphere, the sea
[y, p] = sumdates(ages, errors, where);
plot(1950 - y, 100*p)
title('All dates together')
xlabel('Year (below zero is BCE)')
ylabel('Percent per year')
area = trapz(y, p) %= Total chance
! area 1

# archaeology,earth | common | The age at a depth | Reads an age between dated points in a core or a trench
depth = [10 60 140 220]; %? Dated depths | cm | list
years = [300 1450 3900 6100]; %? Ages there | years ago | list
find_at = 100; %? Depth of the find | cm | 0 to 1000
age = interp1(depth, years, find_at) %= Age | years ago
rate = (depth(end) - depth(1))/(years(end) - years(1))*1000 %= Average build-up | cm in 1,000 years
plot(years, depth)
hold on
scatter(age, find_at)
legend('Layers', 'The find')
title('Depth and age')
xlabel('Years ago')
ylabel('Depth, cm')
! age 2675

# archaeology,earth | common | Potassium-argon | For volcanic rock from about 100,000 years old to the age of the Earth
$ t=\frac1\lambda\ln\!\left(1+\frac{\lambda}{\lambda_e}\frac{^{40}\mathrm{Ar}^*}{^{40}\mathrm{K}}\right)
ratio = 0.0001; %? Argon-40 from decay for each potassium-40 | atoms | 0.000001 to 1
L = 5.543e-10;  Le = 0.581e-10;
age = log(1 + L/Le*ratio)/L/1e6 %= Age | million years
r = logspace(-6, 0, 200);
plot(log(1 + L/Le*r)/L/1e6, r)
title('Argon builds up with time')
xlabel('Million years')
ylabel('Argon-40 for each potassium-40')
! age 1.7203

# archaeology,earth | advanced | Argon-argon | The sharper form of potassium-argon, measured beside a mineral of known age
$ t=\frac1\lambda\ln(1+JR)
R = 12; %? Argon-40 from decay for each argon-39 | ratio | 0.001 to 500
known = 28.201; %? Age of the standard mineral | million years | 0.1 to 1200
Rs = 15; %? The same ratio in the standard | ratio | 0.01 to 500
L = 5.543e-10;
J = (exp(L*known*1e6) - 1)/Rs %= J
age = log(1 + J*R)/L/1e6 %= Age | million years
! age 22.578

# archaeology,earth | advanced | Uranium-series, for caves and coral | For stalagmites, flowstone and coral up to about 500,000 years old
$ \left[\tfrac{^{230}Th}{^{238}U}\right]=1-e^{-\lambda_{230}t}+\tfrac{\delta}{1000}\tfrac{\lambda_{230}}{\lambda_{230}-\lambda_{234}}\left(1-e^{-(\lambda_{230}-\lambda_{234})t}\right)
Th = 0.5; %? Thorium-230 to uranium-238 | activity ratio | 0.001 to 1.5
extra = 100; %? Extra uranium-234 today, δ | per thousand | -200 to 1000
a = 9.1705e-6;  b = 2.82206e-6;
f = @(t) 1 - exp(-a*t) + extra/1000*a/(a - b)*(1 - exp(-(a - b)*t)) - Th;
if f(700000) < 0
  error_text = 'Too old for this method, or the sample has lost uranium' %= Result
else
  age = fzero(f, [0 700000]) %= Age | years
  first = extra*exp(b*age) %= Extra uranium-234 at the start | per thousand
end
t = linspace(0, 500000, 300);
plot(t, 1 - exp(-a*t) + extra/1000*a/(a - b)*(1 - exp(-(a - b)*t)))
title('Thorium grows as uranium decays')
xlabel('Years')
ylabel('Thorium-230 to uranium-238')
! age 65376

# earth,archaeology | advanced | Uranium-lead | Two clocks in one crystal. If they agree, the zircon has stayed closed
$ \frac{^{206}Pb^*}{^{238}U}=e^{\lambda_{238}t}-1,\quad\frac{^{207}Pb^*}{^{235}U}=e^{\lambda_{235}t}-1
r68 = 0.18; %? Lead-206 to uranium-238 | ratio | 0.0001 to 1.1
r75 = 1.85; %? Lead-207 to uranium-235 | ratio | 0.001 to 90
L8 = 1.55125e-10;  L5 = 9.8485e-10;
one = log(1 + r68)/L8/1e6 %= Age from uranium-238 | million years
two = log(1 + r75)/L5/1e6 %= Age from uranium-235 | million years
apart = 100*(1 - one/two) %= The clocks differ by | percent
t = linspace(0, max(one, two)*1.5, 200)*1e6;
plot(exp(L5*t) - 1, exp(L8*t) - 1)
hold on
scatter(r75, r68)
legend('Where the clocks agree', 'This crystal')
title('Concordia')
xlabel('Lead-207 to uranium-235')
ylabel('Lead-206 to uranium-238')
! one 1067.0
! two 1063.4

# earth,archaeology,astronomy | advanced | Isochron: age from the slope of a line | Several minerals from one rock, with no guess about where they began
$ \left(\tfrac{D}{S}\right)=\left(\tfrac{D}{S}\right)_0+\left(\tfrac{P}{S}\right)(e^{\lambda t}-1)
P = [0.1 0.5 1.0 1.5 2.0]; %? Parent to stable, such as Rb-87 to Sr-86 | ratio | list
D = [0.7056 0.7318 0.7646 0.7974 0.8301]; %? Daughter to stable, such as Sr-87 to Sr-86 | ratio | list
pair = 'rubidium-strontium'; %? Pair | rubidium-strontium, samarium-neodymium, rhenium-osmium, lutetium-hafnium
L = 1.3972e-11;
if pair == 'samarium-neodymium'
  L = 6.54e-12;
elseif pair == 'rhenium-osmium'
  L = 1.666e-11;
elseif pair == 'lutetium-hafnium'
  L = 1.867e-11;
end
p = polyfit(P, D, 1);
age = log(1 + p(1))/L/1e9 %= Age | billion years
start = p(2) %= Daughter to stable at the start
scatter(P, D)
hold on
plot(P, polyval(p, P))
legend('Minerals', 'Isochron')
title('Isochron')
xlabel('Parent to stable')
ylabel('Daughter to stable')
! age 4.543 0.5
! start 0.699 0.1

# archaeology,earth | common | Luminescence: when sand last saw the sun | For buried sand, pottery and burnt flint
$ t=\frac{D_e}{\dot D}
dose = 45; %? Dose stored in the grains | Gy | 0.1 to 500
dry = 3.2; %? Dose each year from the soil, dry | Gy in 1,000 years | 0.3 to 10
water = 15; %? Water in the soil | percent of dry weight | 0 to 60
sky = 0.2; %? Dose from space | Gy in 1,000 years | 0.02 to 0.4
error = 5; %? Error in the stored dose | percent | 1 to 30
% Water soaks up part of the dose. 1.25 is the usual factor for beta rays; gamma rays differ slightly.
each = dry/(1 + 1.25*water/100) + sky %= Real dose | Gy in 1,000 years
age = dose/each %= Age | thousand years
plus_minus = age*sqrt(error^2 + 5^2)/100 %= Error, with 5% for the soil | ± thousand years
! each 2.8947
! age 15.546

# archaeology,earth | advanced | Luminescence: dose from the growth curve | Finds the stored dose from the light given off after known doses
$ L(D)=L_{max}\left(1-e^{-D/D_0}\right)
dose = [0 20 40 80 160 320]; %? Doses given | Gy | list
light = [0 1.81 3.30 5.51 7.98 9.59]; %? Light seen | ratio | list
natural = 4.5; %? Light from the find itself | ratio | 0.01 to 50
miss = @(q) sum((light - q(1)*(1 - exp(-dose/q(2)))).^2);
q = fminsearch(miss, [max(light)*1.1 max(dose)/3]);
if natural < q(1)
  found = -q(2)*log(1 - natural/q(1)) %= Dose stored in the find | Gy
else
  found = NaN %= Too old: the grains are full
end
full = q(2) %= Dose where it starts to fill up | Gy
x = linspace(0, max(dose), 200);
scatter(dose, light)
hold on
plot(x, q(1)*(1 - exp(-x/q(2))))
legend('Measured', 'Growth curve')
title('Light grows with dose')
xlabel('Dose, Gy')
ylabel('Light')
! full 100 1
! found 59.8 1.5

# archaeology,environment,data | advanced | Tree rings: match a timber to a dated pattern | Slides the sample along until the wide and narrow years line up
$ t=r\sqrt{\frac{n-2}{1-r^2}}
begins = 1500; %? First year of the dated pattern | year | -8000 to 2000
grew = 180; %? Ring of the dated pattern where the example timber starts | ring | 1 to 240
noise = 0.12; %? How different the two trees are | share | 0.01 to 0.8
% Made-up trees. Put your own ring widths in the next two lines: master is the dated pattern, sample is yours.
rng(7);  climate = randn(1, 320);  master = exp(0.25*climate + noise*randn(1, 320));
sample = exp(0.25*climate(grew:grew + 79) + noise*randn(1, 80));
[at, r, t, all] = crossdate(sample, master);
first = begins + at - 1 %= The first ring grew in | year
last = first + numel(sample) - 1 %= The last ring grew in | year
strength = t %= Strength of the match (more than 6 is strong)
plot(begins + (0:numel(all) - 1), all)
title('How well each position fits')
xlabel('Year of the first ring')
ylabel('t')
! first 1679

# archaeology,earth | advanced | Fission tracks | Counts the scars uranium leaves in glass and crystals
$ t=\frac1{\lambda_D}\ln\!\left(1+\lambda_D\,\zeta\,g\,\rho_d\frac{\rho_s}{\rho_i}\right)
rs = 1200000; %? Natural tracks | per cm² | 1000 to 50000000
ri = 2500000; %? Tracks made in the reactor | per cm² | 1000 to 50000000
rd = 1100000; %? Tracks in the test glass | per cm² | 10000 to 10000000
zeta = 350; %? Laboratory’s zeta | years cm² | 50 to 1000
L = 1.55125e-10;
age = log(1 + L*zeta*0.5*rd*rs/ri)/L/1e6 %= Age | million years
! age 91.7 0.5

# earth,archaeology | advanced | How long a rock has lain in the open | Rays from space make beryllium-10 in surface rock
$ t=\frac{-1}{\lambda+\rho\varepsilon/\Lambda}\ln\!\left(1-\frac{N(\lambda+\rho\varepsilon/\Lambda)}{P}\right)
N = 100000; %? Beryllium-10 found | atoms per gram | 1000 to 10000000
P = 5; %? Made each year at that place | atoms per gram | 2 to 100
wear = 0; %? Wearing away | mm in 1,000 years | 0 to 20
k = log(2)/1.387e6 + 2.65*wear*1e-4/160;
if N*k/P < 1
  age = -log(1 - N*k/P)/k %= Time in the open | years
else
  age = NaN %= Older than this rate of wear allows
end
! age 20101

# earth,environment | common | Lead-210, for the last 150 years of mud | Dates lake beds and salt marshes since about 1870
$ t=\frac1\lambda\ln\frac{A_0}{A}
top = 200; %? Extra lead-210 at the surface | Bq per kg | 5 to 2000
here = 50; %? Extra lead-210 in this layer | Bq per kg | 0.5 to 2000
half = 22.2; %? Half-life | years | 22 to 22.5
age = half/log(2)*log(top/here) %= Age of the layer | years
year = 2026 - age %= About the year
! age 44.4

# archaeology,chemistry,biology | advanced | Amino acids in shell and bone | Molecules slowly flip to their mirror image, faster when warm
$ t=\frac{1}{2k}\left[\ln\frac{1+D/L}{1-D/L}-\ln\frac{1+D_0}{1-D_0}\right]
DL = 0.30; %? Mirror-image share, D to L | ratio | 0.01 to 0.98
start = 0.02; %? The same when new | ratio | 0 to 0.1
k = 0.000006; %? Rate at 10 °C, from finds of known age | each year | 0.0000001 to 0.001
warmth = 10; %? Average ground temperature | °C | -10 to 35
energy = 122; %? Activation energy | kJ per mole | 90 to 140
rate = k*exp(energy*1000/8.314*(1/283.15 - 1/(warmth + 273.15)));
age = (log((1 + DL)/(1 - DL)) - log((1 + start)/(1 - start)))/(2*rate) %= Age | years
! age 48253

# archaeology,earth | common | Obsidian: water creeping into glass | A fresh edge on volcanic glass takes in water at a steady law
$ x^2=kt
rim = 4; %? Depth of the damp rim | thousandths of a mm | 0.5 to 25
k = 5; %? Local rate | µm² in 1,000 years | 0.2 to 30
error = 0.2; %? Error in the depth | ± µm | 0.05 to 1
age = rim^2/k*1000 %= Age | years
plus_minus = 2*rim*error/k*1000 %= Error | ± years
! age 3200

# archaeology,history | common | Average date of broken pottery | Uses when each kind of pottery was made (Stanley South’s method)
$ \bar{Y}=\frac{\sum f_i m_i}{\sum f_i}
middle = [1700 1733 1767 1791 1805]; %? Middle year of each kind | year | list
count = [12 30 55 20 6]; %? Pieces found | pieces | list
mean_date = sum(middle.*count)/sum(count) %= Average date | year
bar(middle, count)
title('Pieces by the middle year of their kind')
xlabel('Year')
ylabel('Pieces')
! mean_date 1757.9

# archaeology,history | common | Clay pipe stems | The hole in English clay pipes shrank as time passed (Binford’s formula)
$ Y=1931.85-38.26X
sizes = [5 6 7 8]; %? Hole sizes | 64ths of an inch | list
count = [22 40 18 5]; %? Stems of each size | stems | list
X = sum(sizes.*count)/sum(count);
year = 1931.85 - 38.26*X %= Average date | year
! year 1699.59

# archaeology,data | advanced | Put graves or pits in order by what they hold | Finds the order in which styles rise and fall
% Rows are places, columns are styles. Change the counts to yours.
A = [2 9 14; 20 5 0; 0 3 19; 12 14 2; 6 15 7];
r = sum(A, 2);  c = sum(A, 1);  n = sum(r);
S = (A/n - (r/n)*(c/n))./sqrt((r/n)*(c/n));
[V, D] = eig(S*S');
[big, i] = max(diag(D));
score = V(:, i)./sqrt(r/n);
if score(2) > score(3)
  score = -score;
end
[s, order] = sort(score);
order = order' %= Places from one end of time to the other
share = 100*A(order, :)./sum(A(order, :), 2);
plot(1:numel(order), share)
legend('Style A', 'Style B', 'Style C')
title('Styles rise and fall')
xlabel('Place in the order')
ylabel('Percent')
first = order(1);
last = order(end);
! first 2
! last 3
`;
