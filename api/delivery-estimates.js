'use strict';
// Retired planning simulator. Old installed clients must not forward requests.
module.exports=function retiredDeliveryEstimates(req,res){
 res.setHeader('Cache-Control','no-store');
 return res.status(410).json({ok:false,error:'delivery_estimates_retired'});
};
