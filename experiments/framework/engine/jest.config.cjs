const e=process.env.ENG
const conf=require(e+'/jest.config.js')
module.exports={...conf,rootDir:e,roots:[__dirname],cacheDirectory:__dirname+'/cache',testRegex:'/mapping.test.js$',transform:{'^.+\\.[tj]sx?$':[require.resolve('babel-jest',{paths:[e]}),{configFile:e+'/babel.config.js'}]}}
module.exports.globals.CC_EDITOR=false;module.exports.modulePathIgnorePatterns=[__dirname+"/home/"];
Object.assign(module.exports.moduleNameMapper,{'^cc$':e+'/exports/base.ts','^cc/editor/(.*)$':e+'/editor/exports/$1.ts'})
