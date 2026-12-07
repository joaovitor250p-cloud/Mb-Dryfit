export type ZoomPoint = {x:number;y:number};
export const fitPhoto=(image:ZoomPoint,stage:ZoomPoint):ZoomPoint=>{
  if(image.x<=0||image.y<=0||stage.x<=0||stage.y<=0)return {x:0,y:0};
  const scale=Math.min(stage.x/image.x,stage.y/image.y);
  return {x:image.x*scale,y:image.y*scale};
};
export const limitPhotoPan=(pan:ZoomPoint,zoom:number,image:ZoomPoint,stage:ZoomPoint):ZoomPoint=>{
  const x=Math.max(0,(image.x*zoom-stage.x)/2),y=Math.max(0,(image.y*zoom-stage.y)/2);
  return {x:Math.min(x,Math.max(-x,pan.x)),y:Math.min(y,Math.max(-y,pan.y))};
};
export const zoomPhotoAt=(pan:ZoomPoint,anchor:ZoomPoint,ratio:number):ZoomPoint=>({
  x:anchor.x-(anchor.x-pan.x)*ratio,
  y:anchor.y-(anchor.y-pan.y)*ratio,
});
