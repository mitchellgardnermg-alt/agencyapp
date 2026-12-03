let demoState: unknown = null;
export async function GET(){return Response.json({state:demoState})}
export async function POST(request:Request){demoState=await request.json();return Response.json({ok:true})}
