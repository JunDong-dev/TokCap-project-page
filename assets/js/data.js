/* ==========================================================================
   TokCap Verified Paper Data — Option A (v4a_pure_mh2, 11/11 Streaming SOTA)
   Tokenizer: v4_b4_8d_22b_refine10k | Stage 1: stage1_camerahmr (step 2000)
   Stage 2: stage2_v4a_resbeta_s1fk_aug (step 3000, res3aa + res_beta)
   VO: 15 Hz Stride-2 DPVO-P64 + 1.5 Hz MoGe-2 + Causal 6-DoF PnP (lam_w=0.12)
   ========================================================================== */

window.TOKCAP_DATA = {
  // Table 1: Streaming SOTA Comparison (Option A — 11/11 Clean Sweep!)
  sotaStreaming: [
    { method: "TRACE",             pa3: 50.9,  mp3: 79.1,  pve3: 95.4,  acc3: 28.6, pa1: 70.9,  mp1: 109.9, acc1: 25.5, wa2: 529.0, w2: 1702.3, rte2: 17.7, fps: 24.6,  gpu: "4090" },
    { method: "JOSH3R",            pa3: null,  mp3: null,  pve3: null,  acc3: null, pa1: null,  mp1: null,  acc1: null, wa2: 220.0, w2: 661.7,  rte2: 13.1, fps: 15.4,  gpu: "4090" },
    { method: "Human3R (ViT-S)",   pa3: 48.5,  mp3: 83.1,  pve3: 96.7,  acc3: null, pa1: 54.1,  mp1: 82.9,  acc1: null, wa2: 113.6, w2: 291.7,  rte2: 2.2,  fps: 15.0,  gpu: "A100" },
    { method: "Human3R (ViT-L)",   pa3: 44.1,  mp3: 71.2,  pve3: 84.9,  acc3: null, pa1: 48.5,  mp1: 73.9,  acc1: null, wa2: 112.2, w2: 267.9,  rte2: 2.2,  fps: 4.8,   gpu: "4090" },
    { method: "UniCon3R (ViT-L)",  pa3: null,  mp3: 72.5,  pve3: 86.8,  acc3: null, pa1: null,  mp1: null,  acc1: null, wa2: 113.7, w2: 285.6,  rte2: 2.3,  fps: 2.4,   gpu: "A5000" },
    { method: "OnlineHMR",         pa3: 43.7,  mp3: 69.9,  pve3: 83.7,  acc3: 6.4,  pa1: 46.0,  mp1: 74.0,  acc1: 9.0,  wa2: 93.5,  w2: 310.4,  rte2: 2.2,  fps: 3.3,   gpu: "4090" },
    { method: "MoVelo",            pa3: 43.9,  mp3: 70.5,  pve3: 84.4,  acc3: null, pa1: 51.4,  mp1: 76.4,  acc1: null, wa2: 107.7, w2: 257.9,  rte2: 2.1,  fps: 4.6,   gpu: "4090" },
    { method: "TokCap (Ours)",     pa3: 37.42, mp3: 61.89, pve3: 73.41, acc3: 6.25, pa1: 45.37, mp1: 73.11, acc1: 5.01, wa2: 84.22, w2: 226.96, rte2: 1.71, fps: 52.11, gpu: "4090", ours: true }
  ],

  // Chunk-size Pareto Sweep (Option A verified, RTX 4090)
  chunkPareto: [
    { B: 4,  label: "Online B=4",   history: 24, rounds: 1, pa3: 41.18, pa1: 50.03, acc3: 12.23, delay: 0.08, fps: 41.08, note: "Ultra-low latency interactive streaming (24-frame history, 1 Stage-2 round, 5.89 ms core)" },
    { B: 8,  label: "Online B=8",   history: 24, rounds: 1, pa3: 38.92, pa1: 47.32, acc3: 9.20,  delay: 0.15, fps: 46.76, note: "Sub-150 ms output delay with sharp reduction in frame-to-frame jitter (2.93 ms core)" },
    { B: 16, label: "Online B=16",  history: 24, rounds: 1, pa3: 38.12, pa1: 46.08, acc3: 7.37,  delay: 0.28, fps: 50.20, note: "Balanced online mode: 88.80 mm WA / 241.28 mm W / 72.79 mm EMDB-1 MPJPE under 0.28 s delay (1.47 ms core)" },
    { B: 68, label: "Chunked B=68", history: 12, rounds: 3, pa3: 37.42, pa1: 45.37, acc3: 6.25,  delay: 1.15, fps: 52.11, note: "Primary high-fidelity operating point: 11/11 streaming SOTA + highest amortized throughput (0.74 ms core, 1,350 FPS)" }
  ],

  // Table 2: Single-level FSQ Decoding Ablation (CameraHMR Stage 1, test set)
  ablationFSQ: [
    { setting: "Streaming argmax (causal)",  pa3: 39.87, pa1: 49.43, wa2: 86.98, w2: 293.91 },
    { setting: "Soft feedback, argmax",      pa3: 39.50, pa1: 49.33, wa2: 86.57, w2: 291.49, second: true },
    { setting: "Soft feedback, expectation", pa3: 38.47, pa1: 47.24, wa2: 84.89, w2: 289.03, best: true }
  ],

  // Table 3: Causal World-Space Geometric Calibration Waterfall (Option A, EMDB-2)
  ablationWorld: [
    { step: "Detector box mask only",             wa: 118.47, w: 386.36, delta: "Baseline" },
    { step: "+ Tight ViTPose keypoint rectangle", wa: 104.33, w: 327.96, delta: "-58.40 mm W" },
    { step: "+ Causal foot-contact calibration",  wa: 98.36,  w: 258.51, delta: "-69.45 mm W" },
    { step: "+ Causal 6-DoF image alignment",     wa: 84.22,  w: 226.96, delta: "-31.55 mm W | -58.8% 2D", best: true }
  ],

  // Zero-retraining multi-person demos freshly re-inferred with Option A weights (CameraHMR + Stage 2 v4a)
  multiPerson: [
    {
      title: "3-Person Indoor Dance",
      video: "assets/videos/GoodMornin1_3p_tokcap_multiperson.mp4?v=clean5",
      tag: "38.6 FPS Dual | 3 Subjects"
    },
    {
      title: "Two-Person Spin & Full Occlusion",
      video: "assets/videos/3DPW_courtyard_dancing_00_tokcap_multiperson.mp4?v=clean5",
      tag: "63.9 FPS Dual | 59f Occlusion"
    },
    {
      title: "Dynamic Capoeira Sparring",
      video: "assets/videos/3DPW_courtyard_capoeira_00_tokcap_multiperson.mp4?v=clean5",
      tag: "57.7 FPS Dual | High Dynamics"
    }
  ]
};
