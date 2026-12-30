// Geometry and mechanical sequence adapted from the supplied RIGR loader.
export function animateExcavator({ boom, stick, bucket, payload, mudGroup }) {
  const SVG_NS = "http://www.w3.org/2000/svg";

  // Complete animation duration: 3 seconds
  const CYCLE_DURATION = 3000;

  // Gravity in SVG coordinate units per second squared
  const GRAVITY = 220;

  // Mechanical pivot points
  const BOOM_PIVOT = { x: 166, y: 116 };
  const STICK_PIVOT = { x: 192, y: 51 };
  const BUCKET_PIVOT = { x: 243, y: 108 };

  // Shared mechanical timeline.
  // All angles are absolute orientations relative
  // to the original SVG geometry.

  const poses = [

    // Ready position
    { time: 0.00, boom: 8, stick: -2, bucket: -8 },

    // Lower bucket toward the soil
    { time: 0.22, boom: 26, stick: 3, bucket: -5 },

    // Curl bucket and collect soil
    { time: 0.34, boom: 22, stick: 1, bucket: -45 },

    // Lift the loaded bucket
    { time: 0.50, boom: -8, stick: -8, bucket: -30 },

    // Position bucket for dumping
    { time: 0.58, boom: 3, stick: -8, bucket: -30 },

    // Fully tip bucket before releasing mud
    { time: 0.69, boom: 3, stick: -8, bucket: 115 },

    // Hold the dumping position
    { time: 0.82, boom: 3, stick: -8, bucket: 115 },

    // Return to starting position
    { time: 0.93, boom: 8, stick: -2, bucket: -8 },

    // Seamless loop
    { time: 1.00, boom: 8, stick: -2, bucket: -8 }

  ];

  function lerp(a, b, progress) {
    return a + (b - a) * progress;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  // Calculate interpolated mechanical pose.
  function getPose(time) {

    let index = 0;

    while (
      index < poses.length - 2 &&
      time > poses[index + 1].time
    ) {
      index++;
    }

    const start = poses[index];
    const end = poses[index + 1];

    const progress = smoothstep(
      (time - start.time) /
      (end.time - start.time)
    );

    return {
      boom: lerp(start.boom, end.boom, progress),

      stick: lerp(start.stick, end.stick, progress),

      bucket: lerp(
        start.bucket,
        end.bucket,
        progress
      )
    };
  }

  // Rotate a point around a mechanical pivot.
  function rotatePoint(point, pivot, angle) {

    const radians = angle * Math.PI / 180;

    const x = point.x - pivot.x;
    const y = point.y - pivot.y;

    return {
      x: pivot.x +
         x * Math.cos(radians) -
         y * Math.sin(radians),

      y: pivot.y +
         x * Math.sin(radians) +
         y * Math.cos(radians)
    };
  }

  // Convert a point inside the bucket into
  // global SVG coordinates using the same
  // transformations as the mechanical arm.
  function getBucketWorldPoint(point, pose) {

    let result = rotatePoint(
      point,
      BUCKET_PIVOT,
      pose.bucket - pose.stick
    );

    result = rotatePoint(
      result,
      STICK_PIVOT,
      pose.stick - pose.boom
    );

    result = rotatePoint(
      result,
      BOOM_PIVOT,
      pose.boom
    );

    return result;
  }

  // Determine the approximate soil surface.
  function getGroundHeight(x) {

    const surface = [
      { x: 229, y: 173 },
      { x: 240, y: 163 },
      { x: 250, y: 164 },
      { x: 263, y: 155 },
      { x: 275, y: 161 },
      { x: 288, y: 163 },
      { x: 300, y: 173 }
    ];

    for (let i = 0; i < surface.length - 1; i++) {

      const a = surface[i];
      const b = surface[i + 1];

      if (x >= a.x && x <= b.x) {

        const progress =
          (x - a.x) / (b.x - a.x);

        return lerp(a.y, b.y, progress);
      }
    }

    return 173;
  }

  // Mud particles are released ONLY AFTER
  // the bucket reaches its dump position.
  const particleSettings = [
    { release: .700, radius: 3.4, vx: 36, vy: 8 },
    { release: .710, radius: 2.8, vx: 43, vy: 6 },
    { release: .720, radius: 2.2, vx: 31, vy: 12 },
    { release: .730, radius: 3.0, vx: 48, vy: 9 },
    { release: .740, radius: 2.0, vx: 39, vy: 15 },
    { release: .750, radius: 2.6, vx: 45, vy: 11 }
  ];

  const particles = particleSettings.map(
    (settings, index) => {

      const element = document.createElementNS(
        SVG_NS,
        "circle"
      );

      element.setAttribute(
        "r",
        settings.radius
      );

      element.setAttribute("opacity", "0");

      mudGroup.appendChild(element);

      // Select different positions along
      // the actual opening of the bucket.
      const mouthPosition = 0.3 + index * 0.1;

      const localMouth = {
        x: lerp(243, 267, mouthPosition),
        y: lerp(104, 111, mouthPosition)
      };

      const releasePose = getPose(
        settings.release
      );

      // IMPORTANT:
      // Calculate the exact transformed mouth
      // position at the instant of release.
      const origin = getBucketWorldPoint(
        localMouth,
        releasePose
      );

      return {
        ...settings,
        element,
        origin
      };
    }
  );

  function render(elapsedSeconds) {
    const time = (elapsedSeconds % 3) / 3;

    const pose = getPose(time);

    // Apply hierarchical mechanical rotations.
    // Arm sections remain connected.

    boom.setAttribute(
      "transform",
      `rotate(${pose.boom} 166 116)`
    );

    stick.setAttribute(
      "transform",
      `rotate(${pose.stick - pose.boom} 192 51)`
    );

    bucket.setAttribute(
      "transform",
      `rotate(${pose.bucket - pose.stick} 243 108)`
    );

    // Soil becomes visible while the bucket curls.
    // It remains inside the bucket while lifting.
    let payloadOpacity = 0;

    if (time >= .22 && time < .34) {

      payloadOpacity =
        (time - .22) / (.34 - .22);

    } else if (time >= .34 && time < .70) {

      payloadOpacity = 1;

    } else if (time >= .70 && time < .76) {

      const releasedCount = particles.filter(
        particle => time >= particle.release
      ).length;

      payloadOpacity =
        1 - releasedCount / particles.length;
    }

    payload.setAttribute(
      "opacity",
      Math.max(0, payloadOpacity)
    );

    // Render gravity-based mud trajectories.
    particles.forEach(particle => {

      // Never release soil before the dump angle.
      if (elapsedSeconds < particle.release * 3 || getPose(particle.release).bucket < 110) {

        particle.element.setAttribute(
          "opacity",
          "0"
        );

        return;
      }

      const elapsed =
        ((time - particle.release + 1) % 1) *
        CYCLE_DURATION / 1000;

      // Projectile motion:
      // x = x0 + vx*t
      // y = y0 + vy*t + 0.5*g*t²

      const x =
        particle.origin.x +
        particle.vx * elapsed;

      const y =
        particle.origin.y +
        particle.vy * elapsed +
        0.5 * GRAVITY * elapsed * elapsed;

      const ground = getGroundHeight(x);

      // Stop displaying the particle when it
      // reaches the soil surface.
      if (y + particle.radius >= ground) {

        particle.element.setAttribute(
          "opacity",
          "0"
        );

        return;
      }

      particle.element.setAttribute("cx", x);
      particle.element.setAttribute("cy", y);

      particle.element.setAttribute(
        "opacity",
        "1"
      );
    });
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = null;
  let elapsed = 0;
  let lastTimestamp = null;
  const animate = timestamp => {
    if (lastTimestamp !== null) elapsed += Math.min(timestamp - lastTimestamp, 50) / 1000;
    lastTimestamp = timestamp;
    render(elapsed);
    frame = requestAnimationFrame(animate);
  };
  const resume = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    lastTimestamp = null;
    if (document.hidden || reducedMotion.matches) {
  render(reducedMotion.matches ? 0 : elapsed);
  return;
    }
    frame = requestAnimationFrame(animate);
  };
  reducedMotion.addEventListener('change', resume);
  document.addEventListener('visibilitychange', resume);
  render(0);
  resume();
  return () => {
    if (frame !== null) cancelAnimationFrame(frame);
    reducedMotion.removeEventListener('change', resume);
    document.removeEventListener('visibilitychange', resume);
    mudGroup.replaceChildren();
  };
}
