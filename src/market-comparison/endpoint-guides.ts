import type {IPrimitive,PrimitiveRenderContext} from 'openalgo-charts';
export interface ComparisonEndpoint {symbol:string;x:number;y:number;color:string;primary:boolean}
/** Render-only guides use each managed series' own normalized price scale. */
export class ComparisonEndpointGuides implements IPrimitive {
  geometry:ComparisonEndpoint[]=[];
  constructor(private endpoints:()=>ComparisonEndpoint[],private showLines:()=>boolean){}
  zOrder(){return 'normal' as const;}
  autoscaleInfo(){return null;}
  detached(){this.geometry=[];}
  draw(ctx:CanvasRenderingContext2D,rc:PrimitiveRenderContext){
    const d=rc.dpr;this.geometry=this.endpoints().filter(p=>Number.isFinite(p.x+p.y)&&p.y>=0&&p.y<=rc.plotHeight);
    ctx.save();ctx.beginPath();ctx.rect(0,0,rc.plotWidth*d,rc.plotHeight*d);ctx.clip();
    for(const p of this.geometry){
      const y=Math.round(p.y*d)+.5;
      if(this.showLines()&&!p.primary){ctx.globalAlpha=.5;ctx.strokeStyle=p.color;ctx.lineWidth=Math.max(1,Math.round(d));ctx.setLineDash([3*d,4*d]);ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(rc.plotWidth*d,y);ctx.stroke();}
      if(p.x>=0&&p.x<=rc.plotWidth){ctx.globalAlpha=1;ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(p.x*d,p.y*d,2*d,0,Math.PI*2);ctx.fill();}
    }
    ctx.restore();
  }
}
