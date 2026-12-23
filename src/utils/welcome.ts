import en from '../../assets/langs/en.json';
import {t} from '../STRINGS';

type WelcomeKey = Extract<keyof typeof en.home, `welcome${number}`>;

const WELCOME_KEYS = Object.keys(en.home).filter((key): key is WelcomeKey =>
  /^welcome\d+$/.test(key),
);

let lastIndex = -1;

export const getRandomWelcome = (): string => {
  let nextIndex = Math.floor(Math.random() * WELCOME_KEYS.length);

  // 같은 메시지가 연속으로 나오지 않도록 처리
  while (nextIndex === lastIndex) {
    nextIndex = Math.floor(Math.random() * WELCOME_KEYS.length);
  }

  lastIndex = nextIndex;
  return t(`home.${WELCOME_KEYS[nextIndex]}`);
};
