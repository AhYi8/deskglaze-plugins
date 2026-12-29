/// <reference path="./deskglaze.d.ts" />
const zh = desk.lang === 'zh';
const text = zh ? '晴 24°' : 'Sunny 24°';
const title = zh ? '切换岛上天气' : 'Toggle island forecast';
let shown = false;
desk.bar('weather', {text});
desk.commands.register('toggle', {title}, () => {
  shown = !shown;
  desk.island('forecast', shown ? {text, level: 'active', icon: 'E916'} : null);
});
desk.panel([{tag: 'button', text: title, act: 'toggle'}]);
