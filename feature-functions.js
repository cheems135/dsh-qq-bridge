import {libraryFeatures} from './feature-library-functions.js';

// The same functions are used by the ordinary feature and returned as editable
// source. Keep each one self-contained: replacements run with JSON input only.
export function drawingPaper({width,height,background}){
  return {width:width||768,height:height||768,background:background||'#ffffff'};
}

export function drawingBrush({shapes}){
  return shapes.map(shape=>({...shape,stroke:shape.stroke||'#465575',width:shape.width??3}));
}

export function imageStyle({language,style}){
  const words=language==='zh'
    ?{anime:'二维二次元插画。',realistic:'自然写实摄影。',illustration:'手绘插画。',watercolor:'水彩插画。',oil:'油画。',pixel:'像素画。',ink:'水墨画。',chibi:'Q版角色插画。'}
    :{anime:'Two-dimensional anime illustration.',realistic:'Natural realistic photography.',illustration:'Hand-drawn illustration.',watercolor:'Watercolor illustration.',oil:'Oil painting.',pixel:'Pixel art.',ink:'Ink wash painting.',chibi:'Chibi character illustration.'};
  return Object.hasOwn(words,style)?words[style]:'';
}

export const featureFunctions={
  ...libraryFeatures,
  'drawing.paper':{description:'新画布的默认宽高和底色。输入 {width?,height?,background?}，输出 {width,height,background}。',run:drawingPaper,
    valid:v=>v&&[v.width,v.height].every(n=>Number.isInteger(n)&&n>=64&&n<=2048)&&typeof v.background==='string'&&/^(?:#[a-f\d]{3,8}|none|transparent|black|white|red|blue|green|pink|yellow|gray)$/i.test(v.background)},
  'drawing.brush':{description:'画本落笔。输入 {shapes:[笔画]}，输出可由画布校验的笔画数组。',run:drawingBrush,
    valid:v=>Array.isArray(v)&&v.length>0&&v.length<=200&&v.every(s=>s&&typeof s==='object'&&!Array.isArray(s))},
  'image.style':{description:'生图准备时按风格与语言选择画风描述。输入 {language,style}，输出描述文字。',run:imageStyle,
    valid:v=>typeof v==='string'&&v.length<=600}
};
