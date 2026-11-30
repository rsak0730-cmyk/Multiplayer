/** Lightweight CSS-only voxel illustration; decorative so it never masks live server data. */
export function VoxelLandscape({ className = '' }: { className?: string }) {
  return (
    <div className={`voxel-landscape ${className}`} aria-hidden="true">
      <div className="voxel-sky" />
      <div className="voxel-moon" />
      <div className="voxel-cloud voxel-cloud-one" />
      <div className="voxel-cloud voxel-cloud-two" />
      <div className="voxel-island">
        <i className="voxel-grass" />
        <i className="voxel-dirt voxel-dirt-one" />
        <i className="voxel-dirt voxel-dirt-two" />
        <i className="voxel-water" />
        <i className="voxel-tree-trunk" />
        <i className="voxel-tree-top" />
        <i className="voxel-stone" />
        <i className="voxel-flower" />
      </div>
      <div className="voxel-pixel voxel-pixel-one" />
      <div className="voxel-pixel voxel-pixel-two" />
    </div>
  );
}
