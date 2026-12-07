import { personas } from './personas';
export class Session {
  persona = 0;
  visited = new Set<number>();
  answers: number[] = [];
  demoAnswers = false;
  episode = { frames: 0, elapsed: 0 };
  get profile() {
    return personas[this.persona];
  }
  get route() {
    return [0, 1, ...this.profile.order];
  }
  get result() {
    if (this.answers.length !== 4) return '';
    const score = this.answers.reduce((a, b) => a + b, 0);
    return score > 0 ? 'Flex 2' : score < 0 ? 'Prima 1' : 'Prima 1 × Flex 2';
  }
  reset() {
    this.persona = 0;
    this.visited.clear();
    this.answers = [];
    this.demoAnswers = false;
    this.episode = { frames: 0, elapsed: 0 };
  }
}
