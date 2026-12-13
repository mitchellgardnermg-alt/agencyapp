import {NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";

async function staffContext(){
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)return {supabase,membership:null};
  const {data:membership}=await supabase.from("agency_memberships").select("agency_id,role").eq("user_id",user.id).eq("status","active").limit(1).maybeSingle();
  return {supabase,membership};
}

export async function GET(request:Request){
  const {supabase,membership}=await staffContext();
  if(!membership)return NextResponse.json({error:"Sign in required"},{status:401});
  const type=new URL(request.url).searchParams.get("type");
  if(type==="workers"){
    const {data,error}=await supabase.from("workers").select("id,display_name,employee_number,status,reliability_score,right_to_work_status,preferred_locations,max_travel_miles").eq("agency_id",membership.agency_id).order("display_name");
    return error?NextResponse.json({error:error.message},{status:400}):NextResponse.json({items:data});
  }
  const {data,error}=await supabase.from("clients").select("id,company_name,main_contact_name,email,phone,status,venues(id,name,address)").eq("agency_id",membership.agency_id).order("company_name");
  return error?NextResponse.json({error:error.message},{status:400}):NextResponse.json({items:data});
}

export async function POST(request:Request){
  const {supabase,membership}=await staffContext();
  if(!membership||!["owner","admin","scheduler"].includes(membership.role))return NextResponse.json({error:"Administrator access required"},{status:403});
  const body:any=await request.json();
  if(body.type==="worker"){
    const employeeNumber=body.employeeNumber||`SP-${Date.now().toString().slice(-6)}`;
    const {data,error}=await supabase.from("workers").insert({agency_id:membership.agency_id,display_name:String(body.name||"").trim(),employee_number:employeeNumber,status:"onboarding",right_to_work_status:"pending",reliability_score:100,preferred_locations:body.location?[body.location]:[]}).select("id,display_name").single();
    return error?NextResponse.json({error:error.message},{status:400}):NextResponse.json({ok:true,item:data});
  }
  if(body.type==="client"){
    const {data,error}=await supabase.from("clients").insert({agency_id:membership.agency_id,company_name:String(body.name||"").trim(),main_contact_name:body.contact||null,email:body.email||null,phone:body.phone||null,status:"active"}).select("id,company_name").single();
    return error?NextResponse.json({error:error.message},{status:400}):NextResponse.json({ok:true,item:data});
  }
  return NextResponse.json({error:"Unsupported record type"},{status:400});
}
