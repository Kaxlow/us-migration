import {renderSupervised,initSupervised} from './supervised.js?v=boosting-1';
export const render=data=>renderSupervised(data,false);
export const init=data=>initSupervised(data.decisionTreeResults.tasks);
