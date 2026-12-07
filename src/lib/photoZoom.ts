export type ZoomPoint = {x:number;y:number};
export const limitPhotoPan=(pan:ZoomPoint,zoom:number,image:ZoomPoint,stage:ZoomPoint):ZoomPoint=>{
  const x=Math.max(0,(image.x*zoom-stage.x)/2),y=Math.max(0,(image.y*zoom-stage.y)/2);
  return {x:Math.min(x,Math.max(-x,pan.x)),y:Math.min(y,Math.max(-y,pan.y))};
};
export const zoomPhotoAt=(pan:ZoomPoint,anchor:ZoomPoint,ratio:number):ZoomPoint=>({
  x:anchor.x-(anchor.x-pan.x)*ratio,
  y:anchor.y-(anchor.y-pan.y)*ratio,
});
