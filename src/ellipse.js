import {mean, extent, max} from "d3-array";

export function fitEllipse(points) {
  const mx = mean(points, (p) => p[0]);
  const my = mean(points, (p) => p[1]);

  let xx = 0,
    xy = 0,
    yy = 0;
  for (const [x, y] of points) {
    const dx = x - mx;
    const dy = y - my;
    xx += dx * dx;
    xy += dx * dy;
    yy += dy * dy;
  }

  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  const local = points.map(([x, y]) => {
    const dx = x - mx;
    const dy = y - my;
    return [dx * cos + dy * sin, -dx * sin + dy * cos];
  });

  const [xmin, xmax] = extent(local, (p) => p[0]);
  const [ymin, ymax] = extent(local, (p) => p[1]);

  const cx = (xmin + xmax) / 2;
  const cy = (ymin + ymax) / 2;
  let rx = Math.max((xmax - xmin) / 2, 0.001);
  let ry = Math.max((ymax - ymin) / 2, 0.001);

  const scale = Math.max(
    1,
    max(local, ([x, y]) => Math.hypot((x - cx) / rx, (y - cy) / ry)),
  );

  return {
    cx: mx + cx * cos - cy * sin,
    cy: my + cx * sin + cy * cos,
    rx: rx * scale,
    ry: ry * scale,
    rotate: angle,
  };
}
