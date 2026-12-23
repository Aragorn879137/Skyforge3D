import * as THREE from 'three';
import { CourseRing, RaceCourse } from './CourseStorage';

/**
 * Computes clean yaw/pitch angles for every ring along a smooth Catmull-Rom path
 * connecting Start -> Ring 1 -> ... -> Ring N -> Finish.
 */
export function alignCourseRingsAlongSpline(course: RaceCourse): void {
  if (course.rings.length === 0) return;

  const pts: THREE.Vector3[] = [
    new THREE.Vector3(course.start.x, course.start.y + 1.5, course.start.z),
    ...course.rings.map((r) => new THREE.Vector3(r.x, r.y, r.z)),
    new THREE.Vector3(course.finish.x, course.finish.y, course.finish.z),
  ];

  // Align start gate toward Ring 1
  const startDir = new THREE.Vector3().subVectors(pts[1], pts[0]);
  course.start.yaw = Math.atan2(-startDir.x, -startDir.z);

  for (let i = 0; i < course.rings.length; i++) {
    const prev = pts[i];
    const curr = pts[i + 1];
    const next = pts[i + 2];
    const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
    if (tangent.lengthSq() < 0.0001) {
      tangent.subVectors(next, curr).normalize();
    }
    const horiz = Math.hypot(tangent.x, tangent.z);
    course.rings[i].yaw = Math.atan2(tangent.x, tangent.z);
    course.rings[i].pitch = Math.max(-1.1, Math.min(1.1, -Math.atan2(tangent.y, Math.max(0.001, horiz))));
  }

  // Align finish gate facing incoming ring
  const finDir = new THREE.Vector3().subVectors(pts[pts.length - 1], pts[pts.length - 2]);
  course.finish.yaw = Math.atan2(finDir.x, finDir.z);
}

function makeRing(
  idx: number,
  x: number,
  y: number,
  z: number,
  kind: 'standard' | 'boost' = 'standard',
  size: 'tight' | 'standard' | 'wide' = 'standard',
): CourseRing {
  return {
    id: `ring_${idx}`,
    x,
    y,
    z,
    yaw: 0,
    pitch: 0,
    kind,
    size,
  };
}

export function createShowcaseCourses(): RaceCourse[] {
  const now = '2026-12-23T00:00:00.000Z';

  // 1. Nexus Dive: Sapphire Nexus Sky-Crown -> Sweeping Dive into Sentinel Crater
  const nexusDive: RaceCourse = {
    id: 'showcase_nexus_dive',
    name: 'Nexus Dive',
    mode: 'wingsuit',
    isShowcase: true,
    start: { x: 0, y: 54, z: 20, yaw: Math.PI, midAirLaunch: true },
    rings: [
      makeRing(1, 0, 44, 62, 'standard', 'wide'),
      makeRing(2, 14, 34, 108, 'boost', 'standard'),
      makeRing(3, 24, 24, 154, 'standard', 'standard'),
      makeRing(4, 12, 19, 204, 'boost', 'standard'),
      makeRing(5, -6, 16, 254, 'standard', 'standard'),
      makeRing(6, 0, 14, 300, 'boost', 'standard'),
    ],
    thermals: [
      { id: 'nd_th1', x: 18, baseY: -6, topY: 56, z: 184, radius: 9 },
    ],
    finish: { x: 0, y: 12, z: 346, yaw: 0, radius: 9.5 },
    bestTimeSec: null,
    pbSplits: [],
    topRuns: [],
    pbGhost: null,
    updatedAt: now,
  };
  alignCourseRingsAlongSpline(nexusDive);

  // 2. Glacial Slalom: Steep Technical Dive Weaving Down Glacial Spire
  const glacialSlalom: RaceCourse = {
    id: 'showcase_glacial_slalom',
    name: 'Glacial Slalom',
    mode: 'wingsuit',
    isShowcase: true,
    start: { x: 0, y: 108, z: -344, yaw: 0, midAirLaunch: true },
    rings: [
      makeRing(1, 24, 92, -326, 'standard', 'standard'),
      makeRing(2, 42, 76, -304, 'standard', 'tight'),
      makeRing(3, 28, 60, -278, 'boost', 'standard'),
      makeRing(4, -12, 48, -264, 'standard', 'tight'),
      makeRing(5, -38, 34, -242, 'standard', 'standard'),
      makeRing(6, -16, 22, -214, 'boost', 'standard'),
      makeRing(7, 4, 16, -172, 'standard', 'wide'),
    ],
    thermals: [
      { id: 'gs_th1', x: -24, baseY: 0, topY: 64, z: -232, radius: 8.5 },
    ],
    finish: { x: 0, y: 14, z: -136, yaw: Math.PI, radius: 9.5 },
    bestTimeSec: null,
    pbSplits: [],
    topRuns: [],
    pbGhost: null,
    updatedAt: now,
  };
  alignCourseRingsAlongSpline(glacialSlalom);

  // 3. Archipelago Circuit: Full-Map Wingsuit Loop Chaining Updrafts & Boost Rings
  const circuit: RaceCourse = {
    id: 'showcase_archipelago_circuit',
    name: 'Archipelago Circuit',
    mode: 'wingsuit',
    isShowcase: true,
    start: { x: 24, y: 52, z: 0, yaw: -Math.PI / 2, midAirLaunch: true },
    rings: [
      makeRing(1, 108, 42, -16, 'boost', 'wide'),
      makeRing(2, 214, 34, -10, 'standard', 'wide'),
      makeRing(3, 304, 42, -52, 'boost', 'standard'),
      makeRing(4, 246, 54, -182, 'standard', 'wide'),
      makeRing(5, 118, 60, -284, 'boost', 'standard'),
      makeRing(6, -64, 58, -274, 'standard', 'wide'),
      makeRing(7, -218, 46, -176, 'boost', 'standard'),
      makeRing(8, -298, 38, -24, 'standard', 'wide'),
      makeRing(9, -222, 34, 152, 'boost', 'standard'),
      makeRing(10, -78, 30, 264, 'standard', 'wide'),
      makeRing(11, 46, 36, 174, 'boost', 'standard'),
    ],
    thermals: [
      { id: 'ac_th1', x: 282, baseY: -4, topY: 78, z: -112, radius: 11 },
      { id: 'ac_th2', x: -168, baseY: -4, topY: 82, z: -228, radius: 11 },
      { id: 'ac_th3', x: -154, baseY: -4, topY: 74, z: 214, radius: 11 },
    ],
    finish: { x: 0, y: 44, z: 36, yaw: Math.PI, radius: 11.0 },
    bestTimeSec: null,
    pbSplits: [],
    topRuns: [],
    pbGhost: null,
    updatedAt: now,
  };
  alignCourseRingsAlongSpline(circuit);

  return [nexusDive, glacialSlalom, circuit];
}
