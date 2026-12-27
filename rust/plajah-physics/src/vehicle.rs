//! Step 4: Force-Based 4-Wheel Vehicle Dynamics Core (Pacejka Magic Formula Combined Slip,
//! Implicit Wheel Spin Integration, Sprung Suspension Heave/Pitch/Roll, Aero, LSD & ABS/TCS).
//!
//! Game-agnostic engine module matching the exact physical equations and numerical constants of
//! Plajah's existing force-based vehicle dynamics so driving games can move onto the Rust/WASM
//! core without changing handling feel.

const G: f64 = 9.81;
const RHO: f64 = 1.225;
const CX: f64 = 1.5;
const SIM_HZ: f64 = 360.0;

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct VehicleParams {
    pub mass_kg: f32,
    pub wheelbase: f32,
    pub cg_front_dist: f32,
    pub cg_rear_dist: f32,
    pub track_width: f32,
    pub cg_height: f32,
    pub yaw_inertia: f32,
    pub wheel_radius: f32,
    pub wheel_inertia: f32,
    // Tyre Pacejka parameters
    pub mu: f32,
    pub mu_x: f32,
    pub rear_grip: f32,
    pub fz0_front: f32,
    pub fz0_rear: f32,
    pub alpha_peak: f32,
    pub kappa_peak: f32,
    pub relax_length: f32,
    pub load_sens: f32,
    pub cy: f32,
    // Aero & rolling
    pub cl_a: f32,
    pub cd_a: f32,
    pub aero_front: f32,
    pub crr: f32,
    // Drivetrain
    pub front_drive_share: f32,
    pub final_drive: f32,
    pub drivetrain_eff: f32,
    pub idle_rpm: f32,
    pub redline_rpm: f32,
    pub peak_torque_nm: f32,
    pub brake_total_nm: f32,
    pub brake_front_bias: f32,
    pub handbrake_nm: f32,
    pub engine_inertia: f32,
    pub lsd_preload: f32,
    pub lsd_ramp: f32,
    pub steer_max: f32,
    pub is_electric: u32,
    pub ev_torque: f32,
    pub ev_power_w: f32,
    // Suspension
    pub sprung_mass: f32,
    pub pitch_inertia: f32,
    pub roll_inertia: f32,
    pub ks_front: f32,
    pub ks_rear: f32,
    pub cs_front: f32,
    pub cs_rear: f32,
    pub rebound_ratio: f32,
    pub karb_front: f32,
    pub karb_rear: f32,
    pub susp_travel: f32,
    pub roll_centre_h: f32,
    pub anti_pitch: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct WheelTelemetry {
    pub omega: f32,
    pub lat_deflect: f32,
    pub fz: f32,
    pub fx: f32,
    pub fy: f32,
    pub alpha: f32,
    pub kappa: f32,
    pub slide: f32,
    pub grip_use: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct VehicleStateOut {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: f32,
    pub vx: f32,
    pub vz: f32,
    pub yaw_rate: f32,
    pub speed_u: f32,
    pub speed_v: f32,
    pub pitch: f32,
    pub roll: f32,
    pub rpm: f32,
    pub gear: i32,
    pub steer_angle: f32,
    pub ax: f32,
    pub ay: f32,
}

#[inline(always)]
pub fn magic_formula_shape(c: f64, x: f64) -> f64 {
    (c * (((core::f64::consts::FRAC_PI_2 / c).tan()) * x).atan()).sin()
}

/// Evaluate combined-slip Pacejka radial tyre force `(fx, fy, k_slope, grip_use, slide)` matching
/// the exact similarity-method exponent-2.8 envelope and longitudinal spin stiffness.
#[allow(clippy::too_many_arguments)]
pub fn eval_combined_tyre(
    kappa: f64,
    alpha: f64,
    fz: f64,
    fz0: f64,
    mu_base: f64,
    mu_x: f64,
    load_sens: f64,
    kappa_p: f64,
    alpha_p: f64,
    cy: f64,
    denom: f64,
) -> (f64, f64, f64, f64, f64) {
    let mu_e = mu_base * (1.0 - load_sens * (fz / fz0.max(1.0) - 1.0)).clamp(0.65, 1.16);
    let d = mu_e * fz.max(0.0);
    let sx = kappa / kappa_p;
    let sy_n = alpha / alpha_p;
    let sig = (sx.abs().powf(2.8) + sy_n.abs().powf(2.8)).powf(1.0 / 2.8);

    let (fx, fy, k_slope) = if sig > 1e-9 && d > 0.0 {
        let s2 = sx * sx + sy_n * sy_n;
        let c = (CX * sx * sx + cy * sy_n * sy_n) / s2.max(1e-12);
        let f = magic_formula_shape(c, sig);
        let sy_lon = sy_n.abs().min(1.05);
        let sx_lat = sx.abs().min(1.05);
        let sig_lat = (sx_lat * 0.60).hypot(sy_n);
        let sig_lon = sx.hypot(sy_lon * 0.62);
        let fx = (d * mu_x * f * sx) / sig_lon.max(1e-9);
        let fy = (-d * f * sy_n) / sig_lat.max(1e-9);
        let base_k = (d * mu_x * CX * (core::f64::consts::FRAC_PI_2 / CX).tan()) / kappa_p / denom;
        let lat_k = (d * mu_x * f.max(0.25)) / (kappa_p * sig_lon.max(0.22)) / denom;
        let k_slope = if sx.abs() < 1.0 {
            let b_part = base_k * if sig < 1.0 { 1.0 - 0.78 * sig } else { 0.08 };
            b_part.max(lat_k * (1.0 - 0.85 * sx.abs()))
        } else {
            base_k * 0.08
        };
        (fx, fy, k_slope)
    } else if d > 0.0 {
        let k_slope = (d * mu_x * CX * (core::f64::consts::FRAC_PI_2 / CX).tan()) / kappa_p / denom;
        (0.0, 0.0, k_slope)
    } else {
        (0.0, 0.0, 0.0)
    };
    let slide = ((sig - 0.9) / 1.4).clamp(0.0, 1.0);
    (fx, fy, k_slope, sig, slide)
}

/// 85%-blended true Ackermann steering angles `(delta_left, delta_right)` for front wheels.
#[inline]
pub fn ackermann_angles(delta: f64, wheelbase: f64, half_track: f64) -> (f64, f64) {
    let abs_d = delta.abs();
    if abs_d <= 0.015 {
        return (delta, delta);
    }
    let turn_r = wheelbase / abs_d.tan();
    let sgn = delta.signum();
    let ack_in = (wheelbase / (turn_r - half_track).max(0.8)).atan();
    let ack_out = (wheelbase / (turn_r + half_track)).atan();
    let d_in = sgn * (abs_d + (ack_in - abs_d) * 0.85).min(0.72);
    let d_out = sgn * (abs_d + (ack_out - abs_d) * 0.85);
    if sgn > 0.0 { (d_in, d_out) } else { (d_out, d_in) }
}

pub struct FourWheelVehicle {
    pub params: VehicleParams,
    pub gear_ratios: Vec<f64>,
    pub torque_curve: Vec<f64>,
    // World pose
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    // Body-frame velocities (u = forward, v = left, r = yaw rate)
    pub u: f64,
    pub v: f64,
    pub r: f64,
    pub ax: f64,
    pub ay: f64,
    // Sprung chassis heave/pitch/roll
    pub body_init: bool,
    pub yb: f64,
    pub ybv: f64,
    pub th: f64,
    pub thv: f64,
    pub ph: f64,
    pub phv: f64,
    pub road: [f64; 4],
    pub comp: [f64; 4],
    // Drivetrain & assists
    pub gear: i32,
    pub shift_timer: f64,
    pub rpm: f64,
    pub tcs: f64,
    pub steer_angle: f64,
    pub wheels: [WheelTelemetry; 4],
}

impl FourWheelVehicle {
    pub fn new(params: VehicleParams, gear_ratios: &[f32], torque_curve: &[f32]) -> Self {
        let ratios: Vec<f64> = if gear_ratios.is_empty() {
            vec![3.2, 2.1, 1.5, 1.15, 0.92, 0.76]
        } else {
            gear_ratios.iter().map(|&v| v as f64).collect()
        };
        let curve: Vec<f64> = if torque_curve.len() < 2 {
            vec![0.75, 0.92, 1.0, 0.96, 0.88]
        } else {
            torque_curve.iter().map(|&v| v as f64).collect()
        };
        Self {
            rpm: params.idle_rpm as f64,
            params,
            gear_ratios: ratios,
            torque_curve: curve,
            x: 0.0,
            y: 0.0,
            z: 0.0,
            yaw: 0.0,
            u: 0.0,
            v: 0.0,
            r: 0.0,
            ax: 0.0,
            ay: 0.0,
            body_init: false,
            yb: 0.0,
            ybv: 0.0,
            th: 0.0,
            thv: 0.0,
            ph: 0.0,
            phv: 0.0,
            road: [0.0; 4],
            comp: [0.0; 4],
            gear: 1,
            shift_timer: 0.0,
            tcs: 1.0,
            steer_angle: 0.0,
            wheels: [WheelTelemetry::default(); 4],
        }
    }

    pub fn set_pose(&mut self, x: f32, y: f32, z: f32, yaw: f32, vx: f32, vz: f32, yaw_rate: f32) {
        self.x = x as f64;
        self.y = y as f64;
        self.z = z as f64;
        self.yaw = yaw as f64;
        let sy = self.yaw.sin();
        let cy = self.yaw.cos();
        self.u = (vx as f64) * sy + (vz as f64) * cy;
        self.v = (vx as f64) * cy - (vz as f64) * sy;
        self.r = yaw_rate as f64;
        let w0 = (self.u / (self.params.wheel_radius as f64).max(0.1)) as f32;
        for wh in &mut self.wheels {
            wh.omega = w0;
            wh.lat_deflect = 0.0;
        }
    }

    fn sample_curve(&self, f: f64) -> f64 {
        let len = self.torque_curve.len();
        let x = f.clamp(0.0, 1.0) * (len - 1) as f64;
        let i = (x.floor() as usize).min(len - 2);
        self.torque_curve[i] + (self.torque_curve[i + 1] - self.torque_curve[i]) * (x - i as f64)
    }

    /// Advance the 4-wheel chassis by `dt` using 360 Hz fixed substeps.
    /// `ground_h`: ground heights `[FL, FR, RL, RR]` at the 4 wheels; `surf_grip`: tyre-surface grip scale.
    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        dt_raw: f32,
        throttle_in: f32,
        brake_in: f32,
        steer_norm: f32,
        handbrake: bool,
        abs_on: bool,
        tcs_on: bool,
        surf_grip: f32,
        ground_h: [f32; 4],
    ) {
        let frame = (dt_raw as f64).clamp(1e-5, 0.05);
        let c = self.params;
        let m = c.mass_kg as f64;
        let l = c.wheelbase as f64;
        let a = c.cg_front_dist as f64;
        let b = c.cg_rear_dist as f64;
        let track = c.track_width as f64;
        let half_t = track * 0.5;
        let h_cg = c.cg_height as f64;
        let r_wheel = c.wheel_radius as f64;
        let iw_base = c.wheel_inertia as f64;
        let iz = c.yaw_inertia as f64;
        let ms = c.sprung_mass as f64;
        let m_unsprung = m - ms;
        let sigma = c.relax_length as f64;
        let sg = (surf_grip as f64).max(0.15);

        let delta = (steer_norm as f64).clamp(-1.0, 1.0) * (c.steer_max as f64);
        self.steer_angle = delta;
        let (delta_l, delta_r) = ackermann_angles(delta, l, half_t);

        let g_target = [ground_h[0] as f64, ground_h[1] as f64, ground_h[2] as f64, ground_h[3] as f64];
        if !self.body_init {
            self.road = g_target;
            self.comp = [0.0; 4];
            self.yb = 0.25 * (g_target[0] + g_target[1] + g_target[2] + g_target[3]);
            self.ybv = 0.0;
            self.th = ((g_target[2] + g_target[3]) - (g_target[0] + g_target[1])) * 0.5 / l;
            self.thv = 0.0;
            self.ph = ((g_target[0] + g_target[2]) - (g_target[1] + g_target[3])) * 0.5 / track;
            self.phv = 0.0;
            self.body_init = true;
        }
        let road_v = [
            (g_target[0] - self.road[0]) / frame,
            (g_target[1] - self.road[1]) / frame,
            (g_target[2] - self.road[2]) / frame,
            (g_target[3] - self.road[3]) / frame,
        ];

        let pf = [a, a, -b, -b];
        let pl = [half_t, -half_t, half_t, -half_t];
        let fd = c.front_drive_share as f64;
        let drive_share = [fd * 0.5, fd * 0.5, (1.0 - fd) * 0.5, (1.0 - fd) * 0.5];
        let bf = c.brake_front_bias as f64;
        let brake_share = [bf * 0.5, bf * 0.5, (1.0 - bf) * 0.5, (1.0 - bf) * 0.5];

        let rev = self.gear < 0;
        let throttle = (if rev { brake_in } else { throttle_in }).clamp(0.0, 1.0) as f64;
        let brake = (if rev { throttle_in } else { brake_in }).clamp(0.0, 1.0) as f64;

        let n_sub = (frame * SIM_HZ - 1e-4).ceil().max(1.0) as usize;
        let h = frame / n_sub as f64;

        for _ in 0..n_sub {
            let u = self.u;
            let v = self.v;
            let r = self.r;
            let down = 0.5 * RHO * (c.cl_a as f64) * u * u;

            // 1. 4-corner suspension loads (springs, asymmetric bump/rebound dampers, ARBs, bump stops)
            let tyre_lag = 1.0 - (-h / 0.012).exp();
            let s_f = (ms * G * b) / l * 0.5;
            let s_r = (ms * G * a) / l * 0.5;
            let stat = [s_f, s_f, s_r, s_r];
            let mut comp_v = [0.0f64; 4];
            let mut f_corn = [0.0f64; 4];
            for i in 0..4 {
                let targ = self.road[i] + road_v[i] * h;
                let r_new = self.road[i] + (targ - self.road[i]) * tyre_lag;
                let rv = (r_new - self.road[i]) / h;
                self.road[i] = r_new;
                let yc = self.yb - self.th * pf[i] + self.ph * pl[i];
                let ycv = self.ybv - self.thv * pf[i] + self.phv * pl[i];
                self.comp[i] = self.road[i] - yc;
                comp_v[i] = rv - ycv;
            }
            for i in 0..4 {
                let opp = i ^ 1;
                let front = i < 2;
                let ks = if front { c.ks_front } else { c.ks_rear } as f64;
                let karb = if front { c.karb_front } else { c.karb_rear } as f64;
                let cv = comp_v[i].clamp(-3.0, 3.0);
                let reb = c.rebound_ratio as f64;
                let cs_base = if front { c.cs_front } else { c.cs_rear } as f64;
                let cs = cs_base * if cv > 0.0 { 2.0 / (1.0 + reb) } else { (2.0 * reb) / (1.0 + reb) };
                let mut f = stat[i] + ks * self.comp[i] + cs * cv + karb * (self.comp[i] - self.comp[opp]);
                if self.comp[i] > c.susp_travel as f64 {
                    f += ks * 12.0 * (self.comp[i] - c.susp_travel as f64);
                }
                f_corn[i] = f.max(0.0);
            }
            let f_sum = f_corn[0] + f_corn[1] + f_corn[2] + f_corn[3];
            let hb = h_cg - c.roll_centre_h as f64;
            let mp = -ms * self.ax * h_cg * (1.0 - c.anti_pitch as f64)
                + down * (c.aero_front as f64 - b / l) * l
                - (f_corn[0] + f_corn[1]) * a
                + (f_corn[2] + f_corn[3]) * b;
            let mr = ms * self.ay * hb + (f_corn[0] + f_corn[2]) * half_t - (f_corn[1] + f_corn[3]) * half_t;
            self.ybv += ((f_sum - ms * G - down) / ms) * h;
            self.yb += self.ybv * h;
            self.thv += (mp / c.pitch_inertia as f64) * h;
            self.th += self.thv * h;
            self.phv += (mr / c.roll_inertia as f64) * h;
            self.ph += self.phv * h;

            let dir_lon = (m * self.ax * h_cg * c.anti_pitch as f64 + m_unsprung * self.ax * r_wheel) / l * 0.5;
            let dir_lat_f = ((m * b) / l) * self.ay * (c.roll_centre_h as f64) / track;
            let dir_lat_r = ((m * a) / l) * self.ay * (c.roll_centre_h as f64) / track;
            let dir = [-dir_lon - dir_lat_f, -dir_lon + dir_lat_f, dir_lon - dir_lat_r, dir_lon + dir_lat_r];
            let mut fz = [0.0f64; 4];
            for i in 0..4 {
                fz[i] = if f_corn[i] <= 0.0 { 0.0 } else { (f_corn[i] + m_unsprung * G * 0.25 + dir[i]).max(0.0) };
            }

            // 2. Engine, auto gearbox, clutch & TCS
            let mut w_driven = 0.0;
            for i in 0..4 {
                w_driven += self.wheels[i].omega as f64 * drive_share[i];
            }
            let gr = if rev { -3.2 } else { self.gear_ratios[(self.gear - 1).max(0) as usize] };
            let ratio = gr * c.final_drive as f64;
            let rpm_wheels = (w_driven * ratio).abs() * 30.0 / core::f64::consts::PI;
            if self.shift_timer > 0.0 {
                self.shift_timer = (self.shift_timer - h).max(0.0);
            }
            if !rev && self.shift_timer == 0.0 {
                let g_idx = (self.gear - 1).max(0) as usize;
                if g_idx + 1 < self.gear_ratios.len() && rpm_wheels > c.redline_rpm as f64 * 0.97 {
                    self.gear += 1;
                    self.shift_timer = 0.12;
                } else if self.gear > 1 && rpm_wheels * (self.gear_ratios[g_idx - 1] / self.gear_ratios[g_idx]) < c.redline_rpm as f64 * 0.70 {
                    self.gear -= 1;
                    self.shift_timer = 0.08;
                }
            }
            let is_ev = c.is_electric != 0;
            let launch_rpm = if is_ev {
                0.0
            } else if self.gear == 1 || rev {
                c.idle_rpm as f64 + throttle * 0.5 * (c.redline_rpm - c.idle_rpm) as f64
            } else {
                0.0
            };
            let clutch_slip = rpm_wheels < launch_rpm;
            self.rpm = (if clutch_slip { launch_rpm } else { rpm_wheels }).clamp(c.idle_rpm as f64, c.redline_rpm as f64);
            let frac = (self.rpm - c.idle_rpm as f64) / (c.redline_rpm - c.idle_rpm).max(1.0) as f64;
            let mut t_eng = 0.0;
            if self.shift_timer == 0.0 && rpm_wheels < c.redline_rpm as f64 * 1.01 {
                t_eng = if is_ev {
                    throttle * (c.ev_torque as f64).min(c.ev_power_w as f64 / (self.rpm * core::f64::consts::PI / 30.0).max(1.0))
                } else {
                    throttle * (c.peak_torque_nm as f64) * self.sample_curve(frac)
                };
                if throttle < 0.05 && !clutch_slip && rpm_wheels > c.idle_rpm as f64 * 1.2 {
                    t_eng = -0.12 * (c.peak_torque_nm as f64) * frac;
                }
            }

            let mut max_use = 0.0f64;
            for i in 0..4 {
                if drive_share[i] > 0.0 && (self.wheels[i].kappa as f64) * ratio.signum() > 0.02 {
                    max_use = max_use.max(self.wheels[i].grip_use as f64);
                }
            }
            let tcs_target = if tcs_on && t_eng > 0.0 && max_use > 0.97 {
                (1.0 - (max_use - 0.97) * 3.0).max(0.1)
            } else {
                1.0
            };
            self.tcs += (tcs_target - self.tcs) * (h * if tcs_target < self.tcs { 60.0 } else { 8.0 }).min(1.0);
            let demand = if handbrake { 0.0 } else { t_eng * self.tcs * ratio * c.drivetrain_eff as f64 };
            let engaged = self.shift_timer == 0.0 && !clutch_slip && self.gear != 0 && !handbrake;
            let i_eng = if engaged { c.engine_inertia as f64 * ratio * ratio } else { 0.0 };

            // 3. Clutch LSD differentials
            let mut t_wheel = [0.0f64; 4];
            let mut split_axle = |il: usize, ir: usize, ta: f64| {
                let lock_t = c.lsd_preload as f64 + c.lsd_ramp as f64 * ta.abs();
                let ieff = iw_base + i_eng * 0.5;
                let dt_lsd = (0.5 * ieff * (self.wheels[il].omega - self.wheels[ir].omega) as f64 / h).clamp(-lock_t, lock_t);
                t_wheel[il] = ta * 0.5 - dt_lsd;
                t_wheel[ir] = ta * 0.5 + dt_lsd;
            };
            if fd > 0.0 {
                split_axle(0, 1, demand * fd);
            }
            if fd < 1.0 {
                split_axle(2, 3, demand * (1.0 - fd));
            }

            // 4. Pacejka Magic Formula tyres + implicit wheel spin
            let mut ff = 0.0;
            let mut fl = 0.0;
            let mut mz = 0.0;
            for i in 0..4 {
                let wh = &mut self.wheels[i];
                let rear_toe = if i == 2 { -0.0032 } else if i == 3 { 0.0032 } else { 0.0 };
                let steer_i = if i == 0 { delta_l } else if i == 1 { delta_r } else { rear_toe };
                let cs = steer_i.cos();
                let sn = steer_i.sin();
                let pu = u - r * pl[i];
                let pv = v + r * pf[i];
                let vx = pu * cs + pv * sn;
                let vy = -pu * sn + pv * cs;

                let kr = vx.abs() / sigma;
                let mut y_def = wh.lat_deflect as f64;
                y_def = if kr * h > 1e-4 {
                    vy / kr + (y_def - vy / kr) * (-kr * h).exp()
                } else {
                    y_def + vy * h
                };
                let y_max = sigma * 1.3f64.tan();
                y_def = y_def.clamp(-y_max, y_max);
                let alpha = (y_def / sigma).atan();
                let denom = vx.abs().max(2.5);
                let kappa = (wh.omega as f64 * r_wheel - vx) / denom;

                let loose = if i >= 2 && handbrake && u.abs() >= 6.0 { 0.5 } else { 1.0 };
                let mu_base = (c.mu as f64) * loose * if i >= 2 { c.rear_grip as f64 } else { 1.0 } * sg;
                let fz0 = if i < 2 { c.fz0_front } else { c.fz0_rear } as f64;
                let (fx, mut fy, k_slope, grip_use, slide) = eval_combined_tyre(
                    kappa, alpha, fz[i], fz0, mu_base, c.mu_x as f64, c.load_sens as f64,
                    c.kappa_peak as f64, c.alpha_peak as f64, c.cy as f64, denom,
                );
                let low_v = (1.0 - pu.hypot(pv) / 3.0).max(0.0);
                fy -= low_v * fz[i] * 0.6 * vy;

                // Implicit wheel spin integration
                let iw = iw_base + if drive_share[i] > 0.0 { i_eng * drive_share[i] } else { 0.0 };
                let rr = (c.crr as f64) * fz[i] * r_wheel * (wh.omega as f64).signum();
                let inertia = iw + h * k_slope * r_wheel * r_wheel;
                let mut w_next = wh.omega as f64 + (h * (t_wheel[i] - fx * r_wheel - rr)) / inertia;

                let mut tb = brake * (c.brake_total_nm as f64) * brake_share[i];
                if abs_on && vx.abs() > 1.5 && !(handbrake && i >= 2) {
                    let brake_slip = -kappa * vx.signum();
                    let k_target = c.kappa_peak as f64 * 1.02;
                    if brake_slip > k_target {
                        tb *= (1.0 - (brake_slip - k_target) * 10.0).clamp(0.05, 1.0);
                    }
                }
                if handbrake && i >= 2 {
                    tb += c.handbrake_nm as f64;
                }
                if tb > 0.0 {
                    let dw_brake = (tb * h) / inertia;
                    if w_next.abs() <= dw_brake {
                        w_next = 0.0;
                    } else {
                        w_next -= w_next.signum() * dw_brake;
                    }
                }

                wh.omega = w_next as f32;
                wh.lat_deflect = y_def as f32;
                wh.fz = fz[i] as f32;
                wh.fx = fx as f32;
                wh.fy = fy as f32;
                wh.alpha = alpha as f32;
                wh.kappa = kappa as f32;
                wh.grip_use = grip_use as f32;
                wh.slide = slide as f32;

                let fx_b = fx * cs - fy * sn;
                let fy_b = fx * sn + fy * cs;
                ff += fx_b;
                fl += fy_b;
                mz += pf[i] * fy_b - pl[i] * fx_b;
            }

            // 5. Aero drag + chassis planar integration
            let speed = u.hypot(v);
            let drag = 0.5 * RHO * (c.cd_a as f64) * speed;
            ff -= drag * u;
            fl -= drag * v;

            let ax_raw = ff / m;
            let ay_raw = fl / m;
            let du = ax_raw + r * v;
            let dv = ay_raw - r * u;
            let dr = mz / iz;
            let accel_lag = 1.0 - (-h / 0.06).exp();
            self.ax += (ax_raw - self.ax) * accel_lag;
            self.ay += (ay_raw - self.ay) * accel_lag;
            self.u += du * h;
            self.v += dv * h;
            self.r += dr * h;
            self.yaw += self.r * h;

            let sy = self.yaw.sin();
            let cy = self.yaw.cos();
            let vx_w = self.u * sy + self.v * cy;
            let vz_w = self.u * cy - self.v * sy;
            self.x += vx_w * h;
            self.z += vz_w * h;
        }
        self.y = self.yb;
    }

    pub fn state_out(&self) -> VehicleStateOut {
        let sy = self.yaw.sin();
        let cy = self.yaw.cos();
        VehicleStateOut {
            x: self.x as f32,
            y: self.y as f32,
            z: self.z as f32,
            yaw: self.yaw as f32,
            vx: (self.u * sy + self.v * cy) as f32,
            vz: (self.u * cy - self.v * sy) as f32,
            yaw_rate: self.r as f32,
            speed_u: self.u as f32,
            speed_v: self.v as f32,
            pitch: self.th as f32,
            roll: self.ph as f32,
            rpm: self.rpm as f32,
            gear: self.gear,
            steer_angle: self.steer_angle as f32,
            ax: self.ax as f32,
            ay: self.ay as f32,
        }
    }
}
