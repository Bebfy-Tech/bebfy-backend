import {defineConfig} from 'vitest/config';
export default defineConfig({test:{include:['test/performance/**/*.performance-spec.ts'],testTimeout:60000,hookTimeout:60000,fileParallelism:false}});
