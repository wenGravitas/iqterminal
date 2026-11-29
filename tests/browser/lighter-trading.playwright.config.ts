import base from './trading-layout.playwright.config';
import {defineConfig} from '@playwright/test';
export default defineConfig({...base,testMatch:['lighter-ticket.spec.ts'],outputDir:'../../artifacts/lighter-trading-browser',reporter:[['list']]});
