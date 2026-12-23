import { PlatformCollider } from '../engine/Physics';

interface IndexedBounds {
  minCx: number;
  maxCx: number;
  minCz: number;
  maxCz: number;
}

/**
 * 2D XZ spatial hash grid (default 32-unit cells) for O(1) broad-phase queries
 * across large open-world archipelagos. Keeps collision resolution and downward
 * shadow raycasts fast even with hundreds of islands, walls, and moving gondolas.
 */
export class SpatialGrid {
  public readonly cellSize: number;
  private readonly cells = new Map<string, Set<PlatformCollider>>();
  private readonly colliderBounds = new Map<PlatformCollider, IndexedBounds>();
  private readonly queryScratch: PlatformCollider[] = [];
  private readonly seenScratch = new Set<PlatformCollider>();

  constructor(cellSize = 32) {
    this.cellSize = cellSize;
  }

  private cellCoord(v: number): number {
    return Math.floor(v / this.cellSize);
  }

  private cellKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private computeBounds(c: PlatformCollider): IndexedBounds {
    return {
      minCx: this.cellCoord(c.minX),
      maxCx: this.cellCoord(c.maxX),
      minCz: this.cellCoord(c.minZ),
      maxCz: this.cellCoord(c.maxZ),
    };
  }

  public insert(collider: PlatformCollider): void {
    if (this.colliderBounds.has(collider)) {
      this.update(collider);
      return;
    }
    const b = this.computeBounds(collider);
    this.colliderBounds.set(collider, b);

    for (let cx = b.minCx; cx <= b.maxCx; cx++) {
      for (let cz = b.minCz; cz <= b.maxCz; cz++) {
        const key = this.cellKey(cx, cz);
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = new Set();
          this.cells.set(key, bucket);
        }
        bucket.add(collider);
      }
    }
  }

  public insertAll(colliders: PlatformCollider[]): void {
    for (let i = 0; i < colliders.length; i++) {
      this.insert(colliders[i]);
    }
  }

  public remove(collider: PlatformCollider): void {
    const prev = this.colliderBounds.get(collider);
    if (!prev) return;
    for (let cx = prev.minCx; cx <= prev.maxCx; cx++) {
      for (let cz = prev.minCz; cz <= prev.maxCz; cz++) {
        const key = this.cellKey(cx, cz);
        const bucket = this.cells.get(key);
        if (bucket) {
          bucket.delete(collider);
          if (bucket.size === 0) this.cells.delete(key);
        }
      }
    }
    this.colliderBounds.delete(collider);
  }

  public update(collider: PlatformCollider): void {
    const prev = this.colliderBounds.get(collider);
    const next = this.computeBounds(collider);
    if (
      prev &&
      prev.minCx === next.minCx &&
      prev.maxCx === next.maxCx &&
      prev.minCz === next.minCz &&
      prev.maxCz === next.maxCz
    ) {
      return;
    }
    if (prev) this.remove(collider);
    this.insert(collider);
  }

  /**
   * Returns all colliders overlapping the square [x-radius..x+radius, z-radius..z+radius].
   * Reuses internal scratch array for zero per-frame allocations.
   */
  public queryArea(x: number, z: number, radius = 24): PlatformCollider[] {
    this.queryScratch.length = 0;
    this.seenScratch.clear();

    const minCx = this.cellCoord(x - radius);
    const maxCx = this.cellCoord(x + radius);
    const minCz = this.cellCoord(z - radius);
    const maxCz = this.cellCoord(z + radius);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.cells.get(this.cellKey(cx, cz));
        if (!bucket) continue;
        bucket.forEach((col) => {
          if (!this.seenScratch.has(col)) {
            this.seenScratch.add(col);
            this.queryScratch.push(col);
          }
        });
      }
    }
    return this.queryScratch;
  }

  public getCellCount(): number {
    return this.cells.size;
  }

  public getTotalIndexed(): number {
    return this.colliderBounds.size;
  }

  public clear(): void {
    this.cells.clear();
    this.colliderBounds.clear();
    this.queryScratch.length = 0;
    this.seenScratch.clear();
  }
}
