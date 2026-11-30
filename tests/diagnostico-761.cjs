const {initializeTestEnvironment,assertSucceeds}=require('@firebase/rules-unit-testing');
const firebase=require('firebase/compat/app');require('firebase/compat/firestore');const fs=require('fs');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-mb-referencias',firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});
 const uid='distribuidor', id='ficha_oc_761', stamp=()=>firebase.firestore.FieldValue.serverTimestamp(), time=firebase.firestore.Timestamp.fromDate(new Date());
 await env.withSecurityRulesDisabled(async c=>{let d=c.firestore();await d.doc('user_roles/'+uid).set({role:'editor',permissions:['orders','sheet_distribution'],disabled:false});
 await d.doc('production_sheets/'+id).set({model:'RAGRAN COM RECORTE NA FRENTE',reference:'10161',pieceType:'CAMISETA',fabric:'UV',volumes:'3',composition:'',trims:'',officeInstructions:'',oc:'761',withdrawalDate:'',tailorInstructions:'',finishingInstructions:'',colors:[{cor:'PRETO',p:'26',m:'52',g:'52',gg:'13',xg:'',detalhes:''}],status:'pending',assignedTailor:'',createdAt:time,createdBy:'criador',updatedAt:time,updatedBy:'enfesto',assignedAt:null,assignedBy:null,enfestoCompletedAt:time,enfestoCompletedBy:'enfesto'});});
 let db=env.authenticatedContext(uid).firestore();let batch=db.batch();batch.update(db.doc('production_sheets/'+id),{status:'assigned',assignedTailor:'MAURO',assignedAt:stamp(),assignedBy:uid,updatedAt:stamp(),updatedBy:uid});
 batch.set(db.doc('cut_orders/'+id),{oc:'761',ref:'10161',model:'RAGRAN COM RECORTE NA FRENTE',office:'MAURO',qty:'143',piecePrice:'R$ 4,00',entry:'',sent:'30/11/2026',due:'10/12/2026',status:'EM ANDAMENTO',deliveredFlag:'',deliveredAt:'',defects:'',discountPiece:'',discountTotal:'',total:'R$ 572,00',paidAt:'',paymentDone:'',source:'manual',manualTotal:false,createdBy:uid,createdAt:stamp(),updatedBy:uid,updatedAt:stamp()});
 try{await assertSucceeds(batch.commit());console.log('DISTRIBUICAO_OK')}finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exit(1)});
