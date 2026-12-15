import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

async function scheduler(){
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return {supabase,membership:null,error:"Sign in required",status:401};
  const {data:membership}=await supabase.from("agency_memberships")
    .select("agency_id,role").eq("user_id",user.id).eq("status","active").limit(1).maybeSingle();
  if(!membership||!["owner","admin","scheduler"].includes(membership.role))
    return {supabase,membership:null,error:"Scheduler access required",status:403};
  return {supabase,membership,error:null,status:200};
}

export async function GET(request:Request){
  const {supabase,membership,error,status}=await scheduler();
  if(!membership) return NextResponse.json({error},{status});
  const bookingId=Number(new URL(request.url).searchParams.get("bookingId")||0);
  const {data:bookings,error:bookingError}=await supabase.from("bookings")
    .select("id,starts_at,ends_at,status,workers_required,clients(company_name),venues(name),job_roles(name),shift_positions(status)")
    .eq("agency_id",membership.agency_id).in("status",["unfilled","partially_filled"])
    .order("starts_at",{ascending:true});
  if(bookingError) return NextResponse.json({error:bookingError.message},{status:400});
  const openBookings=(bookings??[]).map((b:any)=>({
    id:b.id,client:b.clients?.company_name??"Client",venue:b.venues?.name??"Venue",role:b.job_roles?.name??"Role",
    startsAt:b.starts_at,endsAt:b.ends_at,open:(b.shift_positions??[]).filter((p:any)=>["open","offered"].includes(p.status)).length,
    required:b.workers_required
  })).filter((b:any)=>b.open>0);
  let candidates:any[]=[];
  if(bookingId){
    if(!openBookings.some((b:any)=>b.id===bookingId)) return NextResponse.json({error:"Select an open booking"},{status:400});
    const {data,error:candidateError}=await supabase.rpc("get_assignment_candidates",{p_booking_id:bookingId});
    if(candidateError) return NextResponse.json({error:candidateError.message},{status:400});
    candidates=data??[];
  }
  return NextResponse.json({bookings:openBookings,candidates});
}

export async function POST(request:Request){
  const {supabase,membership,error,status}=await scheduler();
  if(!membership) return NextResponse.json({error},{status});
  const body:any=await request.json().catch(()=>({}));
  const bookingId=Number(body.bookingId||0),workerId=Number(body.workerId||0);
  if(!bookingId||!workerId) return NextResponse.json({error:"Choose both a booking and an eligible worker"},{status:400});
  const {data:worker}=await supabase.from("workers").select("id,display_name").eq("agency_id",membership.agency_id).eq("id",workerId).maybeSingle();
  if(!worker) return NextResponse.json({error:"Worker not found"},{status:404});
  const {data:positionId,error:assignError}=await supabase.rpc("assign_worker_to_booking",{p_booking_id:bookingId,p_worker_id:workerId});
  if(assignError) return NextResponse.json({error:assignError.message},{status:400});
  return NextResponse.json({ok:true,positionId,workerName:worker.display_name,bookingId});
}
