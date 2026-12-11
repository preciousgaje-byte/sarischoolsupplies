"use client";

import { Component, FormEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react"
import type { SupabaseClient, User } from "@supabase/supabase-js"
import { ForgotPassword, PasswordRecoveryDialog, isRecoveryLink } from "@/components/PasswordReset"
import { categories, categoryDescriptions, peso, products as defaultProducts, Product, stockLabel } from "@/data"
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client"
import type { Cart, Order, OrderItem, OrderStatus, PaymentMethod, ProfileInfo, ReturnRequest, SavedAddress, ShippingMethod } from "@/lib/store-types"
import {
  clearCartInSupabase,
  createOrderInSupabase,
  createReturnRequestInSupabase,
  fetchProductsFromSupabase,
  loadUserStoreData,
  mapProductRow,
  syncCartItem,
  syncWishlistItem,
  updateOrderStatusInSupabase,
  upsertProfileInSupabase,
} from "@/lib/store-sync"

type Page = "home"|"shop"|"product"|"cart"|"checkout"|"confirmed"|"wishlist"|"account"|"support"|"help"|"order-detail"

/* ---------- helpers ---------- */

const I = ({n}:{n:string}) => <span className="icon" aria-hidden="true">{n}</span>

/**
 * localStorage-backed state.
 * Pass a `scope` (the signed-in user's id, or "guest") to keep each customer's data separate
 * in the same browser. Omit it for data that is meant to be shared (newsletter, reviews).
 */
function stored<T>(baseKey:string, initial:T, scope?:string) {
  const key = scope ? `${baseKey}:${scope}` : baseKey
  const [value,setValue]=useState<T>(initial)
  const [loadedKey,setLoadedKey]=useState<string|null>(null)
  useEffect(()=>{
    // (Re)load whenever the key changes, e.g. when a different customer signs in.
    let next:T = initial
    try {
      const raw = localStorage.getItem(key)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed != null) next = parsed as T
      }
    } catch {}
    setValue(next)
    setLoadedKey(key)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key])
  useEffect(()=>{
    // Never write until the data for THIS key has been loaded, so one customer's data
    // can't be copied into another customer's slot.
    if(loadedKey!==key) return
    try { localStorage.setItem(key,JSON.stringify(value)) } catch {}
  },[key,value,loadedKey])
  return [value,setValue] as const
}

type OrderWithCancel = Order & { cancelReason?: string; cancelledAt?: string }

const CANCEL_REASONS = [
  "Changed my mind",
  "Found a better price elsewhere",
  "Ordered the wrong item or quantity",
  "Need to change delivery address",
  "Need to change payment method",
  "Delivery time is too long",
  "Other",
]

function CancelOrderDialog({order,onClose,onConfirm}:{order:Order;onClose:()=>void;onConfirm:(order:Order,reason:string)=>Promise<void>}){
  const [choice,setChoice]=useState("")
  const [custom,setCustom]=useState("")
  const [busy,setBusy]=useState(false)
  const isOther = choice==="Other"
  const ready = !!choice && (!isOther || custom.trim().length>=3)

  const submit=async (e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    if(!ready || busy) return
    setBusy(true)
    try {
      await onConfirm(order, isOther ? `Other: ${custom.trim()}` : choice)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return <div
    role="presentation"
    onClick={onClose}
    style={{position:"fixed",inset:0,background:"rgba(0,0,0,.45)",display:"grid",placeItems:"center",zIndex:1000,padding:"1rem"}}
  >
    <form
      role="dialog" aria-modal="true" aria-label={`Cancel order ${order.id}`}
      onClick={e=>e.stopPropagation()}
      onSubmit={submit}
      style={{background:"#fff",borderRadius:".5rem",padding:"1.5rem",width:"100%",maxWidth:"460px",maxHeight:"90vh",overflowY:"auto",display:"grid",gap:".75rem"}}
    >
      <h3 style={{margin:0}}>Cancel order {order.id}?</h3>
      <p style={{margin:0,color:"var(--muted)"}}>Please tell us why you're cancelling. This helps us improve.</p>
      {CANCEL_REASONS.map(r=><label key={r} style={{display:"flex",gap:".6rem",alignItems:"center",cursor:"pointer"}}>
        <input type="radio" name="cancelReason" value={r} checked={choice===r} onChange={()=>setChoice(r)}/>
        <span>{r==="Other"?"Other (type your own reason)":r}</span>
      </label>)}
      {isOther&&<label style={{display:"grid",gap:".35rem"}}>
        Your reason
        <textarea
          autoFocus required minLength={3} maxLength={300} rows={3}
          value={custom} onChange={e=>setCustom(e.target.value)}
          placeholder="Tell us why you want to cancel this order..."
        />
      </label>}
      <div style={{display:"flex",gap:".5rem",justifyContent:"flex-end",flexWrap:"wrap",marginTop:".25rem"}}>
        <button type="button" className="secondary" onClick={onClose} disabled={busy}>Keep order</button>
        <button type="submit" className="primary" disabled={!ready||busy}>{busy?"Cancelling...":"Confirm cancellation"}</button>
      </div>
    </form>
  </div>
}

class Boundary extends Component<{children:ReactNode},{err:Error|null}>{
  state:{err:Error|null} = {err:null}
  static getDerivedStateFromError(err:Error){ return {err} }
  render(){
    return this.state.err
      ? <section className="section page">
          <h2>Something went wrong.</h2>
          <p>{this.state.err.message}</p>
          <button className="primary" onClick={()=>this.setState({err:null})}>Try again</button>
        </section>
      : this.props.children
  }
}

/* ---------- app ---------- */

export default function Storefront({initialProducts = defaultProducts}:{initialProducts?:Product[]}){
  const [products,setProducts] = useState<Product[]>(initialProducts)
  const supabase = useMemo(()=>getSupabaseBrowserClient(),[])
  const [user,setUser]=useState<User|null>(null)
  const [recoveryOpen,setRecoveryOpen]=useState(false)
  const [page,setPage]=useState<Page>("home"),[chosen,setChosen]=useState(products[0]?.id ?? defaultProducts[0].id),[menu,setMenu]=useState(false)
  const [category,setCategory]=useState("All"),[search,setSearch]=useState(""),[toast,setToast]=useState("")
  // Everything below is stored per customer (user id) so two people sharing one browser never see each other's data.
  const scope = user?.id ?? "guest"
  const [cart,setCart]=stored<Cart>("paper-cart",{},scope),[wishes,setWishes]=stored<string[]>("paper-wishes",[],scope)
  const [orders,setOrders]=stored<OrderWithCancel[]>("paper-orders-v4",[],scope)
  const [returnRequests,setReturnRequests]=stored<ReturnRequest[]>("paper-returns-v4",[],scope)
  const [profile,setProfile]=stored<ProfileInfo>("paper-profile",{firstName:"",lastName:"",phone:""},scope)
  const [address,setAddress]=stored<SavedAddress>("paper-address",{label:"Home",recipient:"",phone:"",street:"",apartment:"",city:"",province:"",postal:""},scope)
  const [selectedOrderId,setSelectedOrderId]=useState<string|null>(null)
  const [confirmedOrderId,setConfirmedOrderId]=useState<string|null>(null)
  const [quickProduct,setQuickProduct]=useState<Product|null>(null),[miniCartOpen,setMiniCartOpen]=useState(false)
  const [promoCode,setPromoCode]=useState(""),[promoDiscount,setPromoDiscount]=useState(0)
  const [searchFocused,setSearchFocused]=useState(false),[recentSearches,setRecentSearches]=stored<string[]>("paper-recent-searches",[],scope),[noticeOpen,setNoticeOpen]=useState(false)

  useEffect(()=>{
    if(!supabase) return
    let active=true
    const syncForUser=async (u:User|null)=>{
      if(!active) return
      setUser(u)
      if(!u) return
      let data:Awaited<ReturnType<typeof loadUserStoreData>>|null=null
      try { data=await loadUserStoreData(supabase,u.id) } catch {}
      if(!active) return

      // Items added while browsing as a guest (before logging in) move into this account once.
      const takeGuest=<T,>(k:string):T|null=>{
        try {
          const raw=localStorage.getItem(`${k}:guest`)
          if(!raw) return null
          localStorage.removeItem(`${k}:guest`)
          return JSON.parse(raw) as T
        } catch { return null }
      }
      const guestCart=takeGuest<Cart>("paper-cart") ?? {}
      const guestWishes=takeGuest<string[]>("paper-wishes") ?? []
      takeGuest("paper-orders-v4"); takeGuest("paper-returns-v4"); takeGuest("paper-profile"); takeGuest("paper-address")

      if(data){
        const merged={...guestCart,...data.cart}
        setCart(merged)
        setWishes(Array.from(new Set([...data.wishes,...guestWishes])))
        setOrders(data.orders)
        setReturnRequests(data.returnRequests)
        if(data.profile) setProfile(data.profile)
        if(data.address) setAddress(data.address)
      } else {
        if(Object.keys(guestCart).length) setCart(prev=>({...guestCart,...prev}))
        if(guestWishes.length) setWishes(prev=>Array.from(new Set([...prev,...guestWishes])))
      }
      try {
        for(const [id,q] of Object.entries(guestCart)) if(!(data && id in data.cart)) void syncCartItem(supabase,u.id,id,q)
        for(const id of guestWishes) if(!(data && data.wishes.includes(id))) void syncWishlistItem(supabase,u.id,id,true)
      } catch {}
    }
    if(isRecoveryLink()) setRecoveryOpen(true)
    supabase.auth.getUser().then(({data})=>syncForUser(data.user ?? null))
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      if(event==="PASSWORD_RECOVERY") setRecoveryOpen(true)
      syncForUser(session?.user ?? null)
    })
    const productChannel = supabase
      .channel("storefront-products-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        (payload) => {
          if (!active) return
          if (payload.eventType === "DELETE" && payload.old?.id) {
            setProducts((prev) => prev.filter((p) => p.id !== String(payload.old.id)))
            return
          }
          if (payload.new && typeof payload.new === "object" && "id" in payload.new) {
            const updated = mapProductRow(payload.new as Record<string, unknown>)
            setProducts((prev) => {
              const exists = prev.some((p) => p.id === updated.id)
              return exists
                ? prev.map((p) => (p.id === updated.id ? updated : p))
                : [...prev, updated]
            })
          }
        }
      )
      .subscribe()
    return ()=>{active=false;subscription.unsubscribe();void supabase.removeChannel(productChannel)}
  },[supabase])

  useEffect(()=>{
    if(!supabase || !user) return
    let active=true
    const orderChannel = supabase
      .channel(`customer-orders-sync-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `user_id=eq.${user.id}` },
        async () => {
          if(!active) return
          try {
            const data = await loadUserStoreData(supabase, user.id)
            if(active) {
              setOrders(data.orders)
              setReturnRequests(data.returnRequests)
            }
          } catch {}
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "return_requests", filter: `user_id=eq.${user.id}` },
        async () => {
          if(!active) return
          try {
            const data = await loadUserStoreData(supabase, user.id)
            if(active) setReturnRequests(data.returnRequests)
          } catch {}
        }
      )
      .subscribe()
    return ()=>{active=false;void supabase.removeChannel(orderChannel)}
  },[supabase, user])

  const notifications = [
    ...orders.slice(0,3).map(o=>({
      id:o.id,
      title:`Order ${o.id}`,
      detail:`${o.status} · ${peso(o.total)}`,
    })),
    ...(wishes.length?[{id:"wishlist",title:"Your wishlist is ready",detail:`${wishes.length} saved product${wishes.length===1?"":"s"} waiting for you.`}]:[]),
  ]

  const items=products.filter(p=>cart[p.id]), subtotal=items.reduce((s,p)=>s+p.price*cart[p.id],0)
  
  const go=(p:Page)=>{
    setPage(p);
    setMenu(false);
    window.scrollTo({top:0,behavior:"smooth"})
  }
  
  const open=(id:string)=>{setChosen(id);go("product")}

  const cancelOrder=async (order:Order,reason:string)=>{
    if(!["To Pay","To Ship"].includes(order.status)) return
    const cancelledAt=new Date().toISOString()
    setOrders(prev=>prev.map(o=>o.id===order.id?{...o,status:"Cancelled",cancelReason:reason,cancelledAt}:o))
    const qtyByProduct=new Map(order.items.map(i=>[i.productId,i.quantity]))
    setProducts(prev=>prev.map(p=>{
      const qty=qtyByProduct.get(p.id)
      return qty?{...p,stock:p.stock+qty}:p
    }))
    if(supabase){
      const {error}=await updateOrderStatusInSupabase(supabase,order.id,"Cancelled",{reason,cancelledAt})
      if(error) console.warn("Could not save cancellation:",error)
      for(const item of order.items){
        await supabase.rpc("restore_product_stock",{p_product_id:item.productId,p_quantity:item.quantity})
      }
    }
    setToast(`Order ${order.id} cancelled.`)
  }
  const add=(id:string,q=1)=>{
    const product=products.find(p=>p.id===id)
    if(!product) return
    const currentQty=cart[id]||0
    if(currentQty+q > product.stock){
      setToast("Cannot add more. Not enough stock.")
      return
    }
    const nextQty=currentQty+q
    setCart(c=>({...c,[id]:nextQty}))
    if(supabase && user) void syncCartItem(supabase,user.id,id,nextQty)
    setToast("Added to your cart")
  }
  const setCartQty=(id:string,q:number)=>{
    setCart(c=>{const n={...c};q>0?n[id]=q:delete n[id];return n})
    if(supabase && user) void syncCartItem(supabase,user.id,id,q)
  }
  const wish=(id:string)=>{
    const alreadySaved=wishes.includes(id)
    setWishes(w=>alreadySaved?w.filter(x=>x!==id):[...w,id])
    if(supabase && user) void syncWishlistItem(supabase,user.id,id,!alreadySaved)
    setToast(alreadySaved?"Removed from wishlist":"Saved to wishlist")
  }
  const cat=(c:string)=>{setCategory(c);setSearch("");go("shop")}
  
  const viewOrder=(id:string)=>{
    setSelectedOrderId(id)
    go("order-detail")
  }

  useEffect(()=>{if(toast){const t=setTimeout(()=>setToast(""),2000);return()=>clearTimeout(t)}},[toast])

  const confirmedOrder = confirmedOrderId ? orders.find(o=>o.id===confirmedOrderId) : null
  const activeOrder = selectedOrderId ? orders.find(o=>o.id===selectedOrderId) : null

  return <div>
    <div className="announcement"><span>Free delivery on orders ₱1,500+</span><span>Sari School Supplies by Sari-Smart</span><button onClick={()=>go("support")}>Need help?</button></div>

    <header>
      <button className="menu" onClick={()=>setMenu(!menu)} aria-label="Toggle menu"><I n="☰"/></button>
      <Logo go={()=>go("home")}/>
      <nav className={menu?"open":""}>
        <button onClick={()=>go("home")}>Home</button>
        <button onClick={()=>go("shop")}>Shop all</button>
        <CategoryNav onSelect={cat}/>
        <button onClick={()=>go("support")}>Support</button>
        <button onClick={()=>go("help")}>FAQ</button>
      </nav>

      <form className="search search-wrap" onSubmit={e=>{
        e.preventDefault()
        const q=search.trim()
        if(q) setRecentSearches(a=>[q,...a.filter(x=>x.toLowerCase()!==q.toLowerCase())].slice(0,5))
        setSearchFocused(false)
        go("shop")
      }}>
        <I n="⌕"/>
        <input
          aria-label="Search products"
          value={search}
          onFocus={()=>setSearchFocused(true)}
          onBlur={()=>setTimeout(()=>setSearchFocused(false),150)}
          onChange={e=>setSearch(e.target.value)}
          placeholder="Search stationery"
        />
        {searchFocused&&(search.trim()||recentSearches.length>0)&&<div className="search-suggestions">
          {(search.trim()
            ? products.filter(p=>`${p.name} ${p.category}`.toLowerCase().includes(search.toLowerCase())).slice(0,5)
                .map(p=>({label:p.name,sub:p.category,run:()=>{setSearch(p.name);setSearchFocused(false);open(p.id)}}))
            : recentSearches.map(q=>({label:q,sub:"Recent search",run:()=>{setSearch(q);setSearchFocused(false);go("shop")}}))
          ).map((x,i)=><button type="button" key={`${x.label}-${i}`} onMouseDown={e=>e.preventDefault()} onClick={x.run}><span>{x.label}</span><small>{x.sub}</small></button>)}
          {!search.trim()&&recentSearches.length>0&&<button type="button" className="clear-recent" onMouseDown={e=>e.preventDefault()} onClick={()=>setRecentSearches([])}>Clear recent searches</button>}
        </div>}
      </form>

      <div className="actions">
        <button
          onClick={()=>setNoticeOpen(v=>!v)}
          aria-label="Notifications"
          aria-expanded={noticeOpen}
          className="notification-button"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
          {notifications.length>0&&<b>{notifications.length}</b>}
        </button>
        
        <button onClick={()=>go("wishlist")} aria-label="Wishlist">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>
        </button>
        
        <button onClick={()=>go("account")} aria-label="Account">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
        </button>
        
        <button onClick={()=>setMiniCartOpen(true)} aria-label="Open mini cart">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path><line x1="3" y1="6" x2="21" y2="6"></line><path d="M16 10a4 4 0 0 1-8 0"></path></svg>
          {Object.values(cart).reduce((a,b)=>a+b,0)>0&&<b>{Object.values(cart).reduce((a,b)=>a+b,0)}</b>}
        </button>
      </div>

      {noticeOpen&&<div className="notification-popover">
        <div><strong>Store updates</strong><button onClick={()=>setNoticeOpen(false)} aria-label="Close notifications">×</button></div>
        {notifications.length
          ? notifications.map(n=><button key={n.id} onClick={()=>{
              setNoticeOpen(false)
              if(n.id==="wishlist") go("wishlist")
              else viewOrder(n.id)
            }}>
              <b>{n.title}</b><small>{n.detail}</small>
            </button>)
          : <p>You’re all caught up.</p>}
        <button className="notification-footer" onClick={()=>{setNoticeOpen(false);go("account")}}>View order history →</button>
      </div>}
    </header>

    {recoveryOpen&&<PasswordRecoveryDialog supabase={supabase} onClose={()=>setRecoveryOpen(false)}/>}

    <main>
      <Boundary>
        {page==="home"&&<Home products={products} go={go} cat={cat} open={open} add={add} wish={wish} wishes={wishes} quickView={setQuickProduct}/>}
        {page==="shop"&&<Shop products={products} category={category} setCategory={setCategory} search={search} setSearch={setSearch} open={open} add={add} wish={wish} wishes={wishes} quickView={setQuickProduct}/>}
        {page==="product"&&<Detail products={products} product={products.find(p=>p.id===chosen) ?? products[0]} add={add} wish={wish} saved={wishes.includes(chosen)} open={open} supabase={supabase} user={user}/>}
        {page==="cart"&&<CartPage products={products} cart={cart} setCartQty={setCartQty} items={items} subtotal={subtotal} go={go} promoCode={promoCode} setPromoCode={setPromoCode} promoDiscount={promoDiscount} setPromoDiscount={setPromoDiscount}/>}
        {page==="checkout"&&<Checkout
          user={user}
          supabase={supabase}
          profile={profile}
          address={address}
          go={go}
          items={items}
          cart={cart}
          subtotal={subtotal}
          promoDiscount={promoDiscount}
          done={async (order)=>{
            setOrders(o=>[order,...o])
            setConfirmedOrderId(order.id)
            setCart({})
            setPromoCode("")
            setPromoDiscount(0)
            // Optimistically sync local product stock
            const qtyByProduct = new Map(order.items.map(i=>[i.productId, i.quantity]))
            setProducts(prev=>prev.map(p=>{
              const orderedQty = qtyByProduct.get(p.id)
              return orderedQty ? {...p, stock: Math.max(0, p.stock - orderedQty)} : p
            }))
            if(supabase){
              const { error } = await createOrderInSupabase(supabase, user?.id ?? null, order)
              if(error){
                setToast(`Order saved locally, but Supabase sync failed: ${error}`)
              } else {
                if(user){
                  await clearCartInSupabase(supabase, user.id)
                  const nextProfile: ProfileInfo = {
                    firstName: order.address.firstName,
                    lastName: order.address.lastName,
                    phone: order.address.phone,
                  }
                  const nextAddress: SavedAddress = {
                    label: address.label || "Home",
                    recipient: `${order.address.firstName} ${order.address.lastName}`.trim(),
                    phone: order.address.phone,
                    street: order.address.street,
                    apartment: address.apartment || "",
                    city: order.address.city,
                    province: order.address.province,
                    postal: order.address.postal,
                  }
                  setProfile(nextProfile)
                  setAddress(nextAddress)
                  await upsertProfileInSupabase(supabase, user.id, nextProfile, nextAddress)
                }
                const freshProducts = await fetchProductsFromSupabase(supabase)
                if(freshProducts && freshProducts.length > 0) setProducts(freshProducts)
              }
            }
            go("confirmed")
          }}
        />}
        {page==="confirmed"&&<Confirmed order={confirmedOrder} go={go} viewOrder={viewOrder}/>}
        {page==="wishlist"&&<Listing title="Your wishlist" products={products.filter(p=>wishes.includes(p.id))} empty="Save stationery you love and find it here whenever you’re ready." open={open} add={add} wish={wish} wishes={wishes} go={go}/>}
        {page==="account"&&<Account
          user={user}
          supabase={supabase}
          profile={profile}
          setProfile={setProfile}
          address={address}
          setAddress={setAddress}
          orders={orders} 
          setOrders={setOrders}
          setProducts={setProducts}
          onCancelOrder={cancelOrder}
          returnRequests={returnRequests} 
          setReturnRequests={setReturnRequests} 
          go={go} 
          viewOrder={viewOrder}
        />}
        {page==="order-detail"&&<OrderDetail
          order={activeOrder}
          go={go}
          onCancelOrder={cancelOrder}
          onRequestReturn={async (order, reason, description) => {
            const newReturn: ReturnRequest = {
              id: `RET-${Date.now().toString().slice(-6)}`,
              orderId: order.id,
              reason,
              description,
              status: "Requested",
              createdAt: new Date().toISOString(),
            }
            setReturnRequests(r => [newReturn, ...r])
            setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status: "Return/Refund" } : o))
            if (supabase) {
              const {error:retErr}=await createReturnRequestInSupabase(supabase, user?.id ?? null, newReturn)
              if(retErr){
                console.warn("Could not save return request:",retErr)
                setToast("Your return could not be saved to the store. Please try again.")
                return
              }
              await updateOrderStatusInSupabase(supabase, order.id, "Return/Refund")
            }
            setToast(`Return request ${newReturn.id} submitted.`)
          }}
        />}
        {page==="support"&&<Support scope={scope}/>}
        {page==="help"&&<HelpPage go={go}/>}
      </Boundary>
    </main>

    <Footer go={go} cat={cat}/>

    {quickProduct&&<QuickView product={quickProduct} close={()=>setQuickProduct(null)} add={(id)=>{add(id);setQuickProduct(null)}} open={open}/>}
    {miniCartOpen&&<MiniCart products={products} items={items} cart={cart} setCartQty={setCartQty} subtotal={subtotal} close={()=>setMiniCartOpen(false)} go={go}/>}
    {toast&&<div className="toast">✓ {toast}</div>}
  </div>
}

/* ---------- shared ---------- */

function CategoryNav({onSelect}:{onSelect:(category:string)=>void}){
  const [isOpen,setIsOpen]=useState(false)
  const container=useRef<HTMLDivElement>(null)
  const trigger=useRef<HTMLButtonElement>(null)

  useEffect(()=>{
    if(!isOpen) return
    const dismiss=(event:PointerEvent)=>{
      if(!container.current?.contains(event.target as Node)) setIsOpen(false)
    }
    const escape=(event:KeyboardEvent)=>{
      if(event.key==="Escape"){
        setIsOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener("pointerdown",dismiss)
    document.addEventListener("keydown",escape)
    return ()=>{
      document.removeEventListener("pointerdown",dismiss)
      document.removeEventListener("keydown",escape)
    }
  },[isOpen])

  return <div
    className="category-nav"
    ref={container}
    onPointerEnter={event=>{
      if(event.pointerType==="mouse"&&window.matchMedia("(min-width: 761px) and (hover: hover)").matches) setIsOpen(true)
    }}
    onPointerLeave={event=>{
      if(event.pointerType==="mouse"&&window.matchMedia("(min-width: 761px) and (hover: hover)").matches) setIsOpen(false)
    }}
    onBlur={event=>{
      if(!event.currentTarget.contains(event.relatedTarget as Node|null)) setIsOpen(false)
    }}
  >
    <button
      ref={trigger}
      className="category-trigger"
      aria-expanded={isOpen}
      aria-controls="header-categories"
      onClick={()=>setIsOpen(value=>!value)}
    >
      Categories
      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d={isOpen?"M2 8l4-4 4 4":"M2 4l4 4 4-4"}/></svg>
    </button>
    {isOpen&&<div className="category-dropdown" id="header-categories">
      {categories.map(c=><button key={c} onClick={()=>{setIsOpen(false);onSelect(c)}}>{c}</button>)}
    </div>}
  </div>
}

function Logo({go}:{go:()=>void}){
  return <button className="logo" onClick={go}><b>S</b><span><strong>Sari School Supplies</strong><small>WRITE · FILE · ORGANIZE</small></span></button>
}

const Heading=({kicker,title,action,onClick}:{kicker:string,title:string,action?:string,onClick?:()=>void})=>
  <div className="heading"><div><p className="eyebrow">{kicker}</p><h2>{title}</h2></div>{action&&<button onClick={onClick}>{action} <I n="→"/></button>}</div>

/* ---------- home ---------- */

function Home({products,go,cat,open,add,wish,wishes,quickView}:{products:Product[];go:(p:Page)=>void;cat:(c:string)=>void;open:(id:string)=>void;add:(id:string)=>void;wish:(id:string)=>void;wishes:string[];quickView:(p:Product)=>void}){
 return <>
  <section className="hero">
    <div>
      <p className="eyebrow">SARI SCHOOL SUPPLIES</p>
      <p className="tag">WRITE · FILE · ORGANIZE</p>
      <h1>Give every idea <em>a place </em></h1>
      <div className="cta"><button className="primary" onClick={()=>go("shop")}>Shop the collection <I n="→"/></button></div>
    </div>
    <div className="heroArt">
      <img src="https://images.unsplash.com/photo-1672611500713-7f9b4693259d?auto=format&fit=crop&w=1400&q=88" alt="Stationery and paper tools arranged on a desk"/>
      <aside><small>DESK RESET</small><strong>Paper essentials,<br/>beautifully sorted.</strong><button onClick={()=>cat("Paper")}>Shop paper →</button></aside>
    </div>
  </section>

  <section className="section">
    <Heading kicker="Find your format" title="Everything in its right place." action="Shop all" onClick={()=>go("shop")}/>
    <div className="categories">
      {categories.map((c,i)=><button onClick={()=>cat(c)} key={c}>
        <img src={products.find(p=>p.category===c)!.image} alt=""/>
        <span>0{i+1}</span>
        <h3>{c}</h3>
        <p>{categoryDescriptions[c]}</p>
      </button>)}
    </div>
  </section>

  <section className="section">
    <Heading kicker="The paper edit" title="Tools for clear thinking." action="View all products" onClick={()=>go("shop")}/>
    <Grid list={products.filter(p=>p.featured).slice(0,4)} {...{open,add,wish,wishes,quickView}}/>
  </section>

  <section className="promo">
    <img src="https://images.unsplash.com/photo-1531346618680-ab17d6dcd07c?auto=format&fit=crop&w=1400&q=88" alt="A stack of colorful notebooks"/>
    <div>
      <p className="eyebrow">BACK TO BETTER ROUTINES</p>
      <h2>Build a desk that works for you.</h2>
      <p>Pair dependable paper goods with simple organizing tools. Buy any three notebooks and save 10% on the set.</p>
      <button className="cream" onClick={()=>cat("Notebooks")}>Shop notebooks →</button>
    </div>
  </section>

  <section className="section">
    <Heading kicker="Most loved" title="Best sellers, for good reason."/>
    <Grid list={products.slice(1,5)} {...{open,add,wish,wishes,quickView}}/>
  </section>

  <Newsletter/>

  <section className="values">
    {["Curated essentials|Useful, dependable supplies selected for real daily work.","Store pickup ready|Order online and collect from participating Sari-Smart branches.","Helpful support|Questions about a product? Our paper team is ready to help."].map(v=>{
      const [a,b]=v.split("|")
      return <div key={a}><strong>{a}</strong><p>{b}</p></div>
    })}
  </section>
 </>
}

function Grid({list,open,add,wish,wishes,quickView}:{list:Product[];open:(id:string)=>void;add:(id:string)=>void;wish:(id:string)=>void;wishes:string[];quickView:(p:Product)=>void}){
  return <div className="grid">{list.map(p=><Card key={p.id} p={p} {...{open,add,wish,quickView}} saved={wishes.includes(p.id)}/>)}</div>
}

function Card({p,open,add,wish,saved,quickView}:{p:Product;open:(id:string)=>void;add:(id:string)=>void;wish:(id:string)=>void;saved:boolean;quickView:(p:Product)=>void}){
  return <article className="card">
    <div className="photo" onClick={()=>open(p.id)}>
      <img src={p.image} alt={p.name}/>
      {p.badge&&<span className="badge">{p.badge}</span>}
      <button className={saved?"heart saved":"heart"} onClick={e=>{e.stopPropagation();wish(p.id)}} aria-label="Save product">♡</button>
      <button className="quick" disabled={p.stock===0} onClick={e=>{e.stopPropagation();add(p.id)}}>{p.stock===0?"Out of stock":"Add to cart ＋"}</button>
      <button className="quickview" onClick={e=>{e.stopPropagation();quickView(p)}}>Quick view</button>
    </div>
    <button className="info" onClick={()=>open(p.id)}>
      <small>{p.category}</small>
      <h3>{p.name}</h3>
      <p className="rating">★ <span>{p.rating} ({p.reviews})</span></p>
      <strong>{peso(p.price)}</strong>
      <em className={p.stock<=15?"low":""}>● {stockLabel(p.stock)}</em>
    </button>
  </article>
}

/* ---------- shop ---------- */

function Shop({products,category,setCategory,search,setSearch,open,add,wish,wishes,quickView}:{products:Product[];category:string;setCategory:(v:string)=>void;search:string;setSearch:(v:string)=>void;open:(id:string)=>void;add:(id:string)=>void;wish:(id:string)=>void;wishes:string[];quickView:(p:Product)=>void}){
  const [sort,setSort]=useState("featured"),[stockOnly,setStockOnly]=useState(false),[saleOnly,setSaleOnly]=useState(false)

  const list=useMemo(()=>products.filter(p=>
    (category==="All"||p.category===category)
    && `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(search.toLowerCase())
    && (!stockOnly||p.stock>0)
    && (!saleOnly||Boolean(p.badge&&/save|sale|new/i.test(p.badge)))
  ).sort((a,b)=>
    sort==="low"?a.price-b.price
    :sort==="high"?b.price-a.price
    :sort==="new"?Number(Boolean(b.badge))-Number(Boolean(a.badge))
    :b.rating-a.rating
  ),[products,category,search,sort,stockOnly,saleOnly])

  return <section className="section page">
    <div className="pageTitle"><p className="eyebrow">SARI SCHOOL SUPPLIES</p><h1>Shop the collection</h1></div>
    <div className="filters">
      <div>{["All",...categories].map(c=><button className={category===c?"active":""} onClick={()=>setCategory(c)} key={c}>{c}</button>)}</div>
      <label><I n="⌕"/><input aria-label="Search catalog" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search products..."/></label>
      <select aria-label="Sort products" value={sort} onChange={e=>setSort(e.target.value)}>
        <option value="featured">Top rated</option>
        <option value="low">Price: low to high</option>
        <option value="high">Price: high to low</option>
        <option value="new">New & featured</option>
      </select>
    </div>
    <div className="advanced-filters">
      <label><input type="checkbox" checked={stockOnly} onChange={e=>setStockOnly(e.target.checked)}/> In stock only</label>
      <label><input type="checkbox" checked={saleOnly} onChange={e=>setSaleOnly(e.target.checked)}/> Sale / special picks</label>
      <button onClick={()=>{setStockOnly(false);setSaleOnly(false);setSearch("");setCategory("All");setSort("featured")}}>Clear filters</button>
    </div>
    <p className="count">{list.length} products</p>
    {list.length
      ? categories.filter(c=>list.some(p=>p.category===c)).map(c=><section className="catalog-category" key={c} aria-label={c}>
          <Heading kicker={`${list.filter(p=>p.category===c).length} essentials`} title={c}/>
          <Grid list={list.filter(p=>p.category===c)} {...{open,add,wish,wishes,quickView}}/>
        </section>)
      : <Empty text="Try a different search or browse another category." action={()=>{setSearch("");setCategory("All")}}/>}
  </section>
}

/* ---------- product detail ---------- */

function Detail({products,product,add,wish,saved,open,supabase,user}:{products:Product[];product:Product;add:(id:string,q:number)=>void;wish:(id:string)=>void;saved:boolean;open:(id:string)=>void;supabase:SupabaseClient|null;user:User|null}){
  const [q,setQ]=useState(1)
  const related=products.filter(p=>p.category===product.category&&p.id!==product.id).slice(0,3)
  useEffect(()=>setQ(1),[product.id])

  return <section className="section page">
    <p className="crumb">Shop / {product.category} / {product.name}</p>
    <div className="detail">
      <div className="detailPhoto"><img src={product.image} alt={product.name}/>{product.badge&&<span className="badge">{product.badge}</span>}</div>
      <div className="detailText">
        <p className="eyebrow">{product.category}</p>
        <h1>{product.name}</h1>
        <p className="rating">★★★★★ <span>{product.rating} · {product.reviews} reviews</span></p>
        <p className="price">{peso(product.price)}</p>
        <p>{product.description}</p>
        <div className="stockline"><span>AVAILABILITY</span><strong>{stockLabel(product.stock)}</strong></div>
        <div className="buy">
          <div>
            <button onClick={()=>setQ(Math.max(1,q-1))}>−</button>
            <b>{q}</b>
            <button disabled={q>=product.stock} onClick={()=>setQ(q+1)}>＋</button>
          </div>
          <button className="primary" disabled={product.stock===0} onClick={()=>add(product.id,q)}>{product.stock===0?"Out of stock":`Add to cart · ${peso(product.price*q)}`}</button>
          <button className={saved?"save saved":"save"} onClick={()=>wish(product.id)} aria-label="Save to wishlist">♡</button>
        </div>
        <p className="benefits">✓ Secure checkout　 ✓ Store pickup available　 ✓ 7-day returns</p>
        <details open><summary>Product details ＋</summary><ul>{product.details.map(d=><li key={d}>{d}</li>)}</ul></details>
        <details><summary>Delivery & returns ＋</summary><p>Metro Manila delivery typically takes 2–4 business days. Orders below ₱1,500 have a demo delivery fee of ₱120. Unused items may be requested for return within 7 days in this prototype.</p></details>
        <Reviews product={product} supabase={supabase} user={user}/>
      </div>
    </div>
    {related.length>0&&<div className="related"><Heading kicker="Pair it with" title="You may also like."/><Grid list={related} open={open} add={id=>add(id,1)} wish={wish} wishes={[]} quickView={()=>{}}/></div>}
  </section>
}

/* ---------- cart ---------- */

function CartPage({products,cart,setCartQty,items,subtotal,go,promoCode,setPromoCode,promoDiscount,setPromoDiscount}:{products:Product[];cart:Cart;setCartQty:(id:string,q:number)=>void;items:Product[];subtotal:number;go:(p:Page)=>void;promoCode:string;setPromoCode:(v:string)=>void;promoDiscount:number;setPromoDiscount:(v:number)=>void}){
  const update=(id:string,q:number)=>{
    const product=products.find(p=>p.id===id)
    if(!product) return
    if(q > product.stock){
      alert(`Only ${product.stock} in stock.`)
      return
    }
    setCartQty(id, q)
  }
  
  if(!items.length) return <section className="section page"><Empty text="Your cart is waiting. Fill it with paper goods for better-organized days." action={()=>go("shop")}/></section>

  return <section className="section page">
    <Heading kicker="Your selection" title="Shopping cart"/>
    <div className="cartLayout">
      <div>
        {items.map(p=><article className="cartItem" key={p.id}>
          <img src={p.image} alt={p.name}/>
          <div>
            <small>{p.category}</small>
            <h3>{p.name}</h3>
            <div className="qty">
              <button onClick={()=>update(p.id,cart[p.id]-1)}>−</button>
              <b>{cart[p.id]}</b>
              <button onClick={()=>update(p.id,cart[p.id]+1)}>＋</button>
            </div>
          </div>
          <aside><strong>{peso(p.price*cart[p.id])}</strong><button onClick={()=>update(p.id,0)}>Remove</button></aside>
        </article>)}
      </div>
      <Summary subtotal={subtotal} action={()=>go("checkout")} promoCode={promoCode} setPromoCode={setPromoCode} promoDiscount={promoDiscount} setPromoDiscount={setPromoDiscount}/>
    </div>
  </section>
}

function Summary({subtotal,action,promoCode,setPromoCode,promoDiscount,setPromoDiscount}:{subtotal:number;action:()=>void;promoCode:string;setPromoCode:(v:string)=>void;promoDiscount:number;setPromoDiscount:(v:number)=>void}){
  const delivery=subtotal>=1500?0:120
  const [promoMessage,setPromoMessage]=useState("")

  return <aside className="summary">
    <p className="eyebrow">ORDER SUMMARY</p>
    <h2>Almost yours.</h2>
    <p><span>Subtotal</span><strong>{peso(subtotal)}</strong></p>
    <p><span>Delivery</span><strong>{delivery?peso(delivery):"Free"}</strong></p>
    <div><span>Promotion</span><strong>{promoDiscount?`−${peso(promoDiscount)}`:peso(0)}</strong></div>
    <div><span>Total</span><strong>{peso(Math.max(0,subtotal+delivery-promoDiscount))}</strong></div>
    <label className="promo-entry">
      Have a coupon?
      <input value={promoCode} onChange={e=>setPromoCode(e.target.value)} placeholder="WELCOME10"/>
      <button className="secondary" onClick={()=>{
        const code=promoCode.trim().toUpperCase()
        const rates:Record<string,number>={WELCOME10:0.10,SARI10:0.10,SCHOOL20:0.20}
        if(!rates[code]){setPromoDiscount(0);setPromoMessage("That code is not valid. Try WELCOME10, SARI10, or SCHOOL20.")}
        else if(subtotal<100){setPromoDiscount(0);setPromoMessage("Minimum order subtotal is ₱100.")}
        else{setPromoDiscount(Math.round(subtotal*rates[code]));setPromoCode(code);setPromoMessage(`${code} applied successfully.`)}
      }}>Apply</button>
      {promoDiscount>0&&<button className="clear-promo" onClick={()=>{setPromoDiscount(0);setPromoCode("");setPromoMessage("Promotion removed.")}}>Remove promotion</button>}
      {promoMessage&&<small>{promoMessage}</small>}
    </label>
    <button className="primary" onClick={action}>Proceed to checkout →</button>
    <small>Choose your preferred payment method at checkout.</small>
  </aside>
}

/* ---------- checkout ---------- */

function Checkout({user,supabase,profile,address,go,items,cart,subtotal,promoDiscount,done}:{user:User|null;supabase:SupabaseClient|null;profile:ProfileInfo;address:SavedAddress;go:(p:Page)=>void;items:Product[];cart:Cart;subtotal:number;promoDiscount:number;done:(order:Order)=>void}){
  const [shipping,setShipping]=useState<ShippingMethod>("standard")
  const [payment,setPayment]=useState<PaymentMethod>("Cash on delivery")
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Auth gate state when customer is not logged in
  const [authMode,setAuthMode]=useState<"signin"|"signup">("signin")
  const [authEmail,setAuthEmail]=useState("")
  const [authPassword,setAuthPassword]=useState("")
  const [authError,setAuthError]=useState("")
  const [authBusy,setAuthBusy]=useState(false)

  // Pre-filled customer contact & address state (persisted across reloads when logged in)
  const [emailVal,setEmailVal]=useState(user?.email ?? "")
  const [firstNameVal,setFirstNameVal]=useState(profile.firstName || "")
  const [lastNameVal,setLastNameVal]=useState(profile.lastName || "")
  const [phoneVal,setPhoneVal]=useState(profile.phone || address.phone || "")
  const [streetVal,setStreetVal]=useState(address.street || "")
  const [cityVal,setCityVal]=useState(address.city || "")
  const [provinceVal,setProvinceVal]=useState(address.province || "")
  const [postalVal,setPostalVal]=useState(address.postal || "")

  useEffect(()=>{
    if(user?.email && !emailVal) setEmailVal(user.email)
  },[user?.email])

  useEffect(()=>{
    if(profile.firstName && !firstNameVal) setFirstNameVal(profile.firstName)
    if(profile.lastName && !lastNameVal) setLastNameVal(profile.lastName)
    if((profile.phone || address.phone) && !phoneVal) setPhoneVal(profile.phone || address.phone)
  },[profile.firstName,profile.lastName,profile.phone,address.phone])

  useEffect(()=>{
    if(address.street && !streetVal) setStreetVal(address.street)
    if(address.city && !cityVal) setCityVal(address.city)
    if(address.province && !provinceVal) setProvinceVal(address.province)
    if(address.postal && !postalVal) setPostalVal(address.postal)
  },[address.street,address.city,address.province,address.postal])

  const handleCheckoutAuth=async (e:FormEvent)=>{
    e.preventDefault()
    if(!supabase || authBusy) return
    setAuthBusy(true)
    setAuthError("")
    try {
      if(authMode==="signin"){
        const {error}=await supabase.auth.signInWithPassword({email:authEmail.trim(),password:authPassword})
        if(error) setAuthError(error.message)
      } else {
        const {error}=await supabase.auth.signUp({email:authEmail.trim(),password:authPassword})
        if(error) setAuthError(error.message)
      }
    } finally {
      setAuthBusy(false)
    }
  }

  if(supabase && !user){
    return <section className="section page">
      <Heading kicker="Account required" title="Sign in to place your order"/>
      <div className="address-card" style={{maxWidth:"520px",marginTop:"1.5rem"}}>
        <span>Customer Login</span>
        <strong>{authMode==="signin"?"Sign in to continue to checkout":"Create an account to continue to checkout"}</strong>
        <form className="profile-form" style={{marginBottom:0,marginTop:"1rem"}} onSubmit={handleCheckoutAuth}>
          <div className="form-grid">
            <label>Email<input type="email" required value={authEmail} onChange={e=>setAuthEmail(e.target.value)} placeholder="you@example.com"/></label>
            <label>Password<input type="password" required minLength={6} value={authPassword} onChange={e=>setAuthPassword(e.target.value)} placeholder="••••••••"/></label>
          </div>
          {authError&&<small style={{color:"var(--terra)"}}>{authError}</small>}
          <div style={{display:"flex",gap:".75rem",flexWrap:"wrap",alignItems:"center",marginTop:".5rem"}}>
            <button className="primary" type="submit" disabled={authBusy}>{authBusy?"Please wait...":authMode==="signin"?"Sign in & continue":"Create account & continue"}</button>
            <button type="button" className="secondary" onClick={()=>{setAuthMode(m=>m==="signin"?"signup":"signin");setAuthError("")}}>
              {authMode==="signin"?"Need an account? Sign up":"Already have an account? Sign in"}
            </button>
            <button type="button" className="link" onClick={()=>go("cart")}>← Back to cart</button>
          </div>
        </form>
        {authMode==="signin"&&<ForgotPassword supabase={supabase} redirectPath="/" initialEmail={authEmail}/>}
      </div>
    </section>
  }

  const shippingFee = shipping==="pickup" ? 0 : shipping==="express" ? 220 : subtotal>=1500 ? 0 : 120

  const submit=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    if(isSubmitting) return
    
    const form=e.currentTarget
    if(!form.reportValidity()) return

    // Stock Validation
    const hasStockIssue = items.some(p => cart[p.id] > p.stock)
    if (hasStockIssue) {
      alert("Some items in your cart exceed available stock. Please adjust quantities.")
      return
    }

    setIsSubmitting(true)
    const f=new FormData(form)
    const v=(k:string)=>String(f.get(k)??"").trim()

    // Simulate slight network delay for realism
    setTimeout(() => {
      const now = new Date()
      const estDelivery = new Date(now)
      estDelivery.setDate(now.getDate() + (shipping==="express" ? 2 : shipping==="pickup" ? 1 : 4))

      const selectedPay: string = payment
      const paymentDetailsSummary =
        selectedPay === "GCash"
          ? `GCash (${v("gcashNumber")})`
          : selectedPay === "Maya"
          ? `Maya (${v("mayaAccount")})`
          : selectedPay === "Credit / debit card"
          ? `Card ending in ${v("cardNumber").replace(/\s+/g, "").slice(-4) || "XXXX"} (${v("cardName")})`
          : "Pay in cash upon delivery"

      done({
        id:`PS-${Math.floor(10000+Math.random()*89999)}`,
        createdAt: now.toISOString(),
        estimatedDelivery: estDelivery.toISOString(),
        status:"To Pay",
        paymentMethod:payment,
        paymentDetails:paymentDetailsSummary,
        shippingMethod:shipping,
        shippingFee,
        discount:promoDiscount,
        subtotal,
        total:Math.max(0,subtotal+shippingFee-promoDiscount),
        address:{
          email:v("email"),
          firstName:v("firstName"),
          lastName:v("lastName"),
          phone:v("phone"),
          street:v("street"),
          city:v("city"),
          province:v("province"),
          postal:v("postal"),
        },
        items:items.map(p=>({
          productId:p.id,
          name:p.name,
          image:p.image,
          unitPrice:p.price,
          quantity:cart[p.id],
        })),
        paymentStatus: payment==="Cash on delivery" ? "Pay on delivery" : "Pending",
      })
    }, 800)
  }

  const shippingOptions:{id:ShippingMethod;name:string;desc:string;fee:string}[] = [
    {id:"standard",name:"Standard delivery",desc:"2–4 business days",fee:subtotal>=1500?"Free":peso(120)},
    {id:"express",name:"Express delivery",desc:"1–2 business days",fee:peso(220)},
    {id:"pickup",name:"Store pickup",desc:"Collect at a participating branch",fee:"Free"},
  ]

  const paymentOptions:{id:PaymentMethod;label:string;desc:string}[]=[
    {id:"Cash on delivery" as PaymentMethod,label:"Cash on Delivery (COD)",desc:"Pay in cash upon delivery"},
    {id:"GCash" as PaymentMethod,label:"GCash",desc:"Pay via GCash e-wallet"},
    {id:"Maya" as PaymentMethod,label:"Maya",desc:"Pay via Maya e-wallet"},
    {id:"Credit / debit card" as PaymentMethod,label:"Credit / Debit Card",desc:"Visa, Mastercard, JCB"},
  ]

  return <section className="section page">
    <Heading kicker="Secure checkout" title="Delivery details"/>
    <form className="checkout" onSubmit={submit}>
      <div>
        <fieldset>
          <legend>01　Contact information</legend>
          <label>Email address<input name="email" required type="email" value={emailVal} onChange={e=>setEmailVal(e.target.value)} placeholder="you@example.com"/></label>
          <div>
            <label>First name<input name="firstName" required value={firstNameVal} onChange={e=>setFirstNameVal(e.target.value)}/></label>
            <label>Last name<input name="lastName" required value={lastNameVal} onChange={e=>setLastNameVal(e.target.value)}/></label>
          </div>
          <label>Mobile number<input name="phone" required minLength={10} value={phoneVal} onChange={e=>setPhoneVal(e.target.value)}/></label>
        </fieldset>

        <fieldset>
          <legend>02　Delivery address</legend>
          <label>Street address<input name="street" required value={streetVal} onChange={e=>setStreetVal(e.target.value)}/></label>
          <div>
            <label>City<input name="city" required value={cityVal} onChange={e=>setCityVal(e.target.value)}/></label>
            <label>Province<input name="province" required value={provinceVal} onChange={e=>setProvinceVal(e.target.value)}/></label>
          </div>
          <label>Postal code<input name="postal" required pattern="[0-9]{4}" value={postalVal} onChange={e=>setPostalVal(e.target.value)}/></label>
        </fieldset>

        <fieldset>
          <legend>03　Delivery option</legend>
          {shippingOptions.map(o=><label className="payment" key={o.id}>
            <input type="radio" name="shipping" checked={shipping===o.id} onChange={()=>setShipping(o.id)}/>
            <span><strong>{o.name}</strong><small>{o.desc} · {o.fee}</small></span>
          </label>)}
        </fieldset>

        <fieldset>
          <legend>04　Payment method</legend>
          {paymentOptions.map(m=>{
            const activePay: string = payment
            const optionId: string = m.id
            const isSelected = activePay === optionId
            return <div key={optionId}>
            <label className="payment">
              <input type="radio" name="pay" checked={isSelected} onChange={()=>setPayment(m.id as PaymentMethod)}/>
              <span><strong>{m.label}</strong><small>{m.desc}</small></span>
            </label>
            {isSelected && optionId==="GCash" && (
              <div style={{margin:".5rem 0 1rem 1.75rem",padding:".9rem 1rem",border:"1px solid var(--line)",borderRadius:".4rem",background:"var(--cream, #faf7f2)",display:"grid",gap:".6rem"}}>
                <small>Send payment to <strong>GCash: 0917-555-0148 (Sari School Supplies)</strong> and enter your GCash number below.</small>
                <label>GCash Mobile Number<input name="gcashNumber" required type="tel" placeholder="09XX XXX XXXX"/></label>
              </div>
            )}
            {isSelected && optionId==="Maya" && (
              <div style={{margin:".5rem 0 1rem 1.75rem",padding:".9rem 1rem",border:"1px solid var(--line)",borderRadius:".4rem",background:"var(--cream, #faf7f2)",display:"grid",gap:".6rem"}}>
                <small>Send payment to <strong>Maya: 0918-555-0192 (Sari School Supplies)</strong> and enter your Maya number below.</small>
                <label>Maya Mobile Number / @handle<input name="mayaAccount" required placeholder="09XX XXX XXXX or @username"/></label>
              </div>
            )}
            {isSelected && optionId==="Credit / debit card" && (
              <div style={{margin:".5rem 0 1rem 1.75rem",padding:".9rem 1rem",border:"1px solid var(--line)",borderRadius:".4rem",background:"var(--cream, #faf7f2)",display:"grid",gap:".6rem"}}>
                <label>Cardholder Name<input name="cardName" required placeholder="Name on card"/></label>
                <label>Card Number<input name="cardNumber" required inputMode="numeric" placeholder="1234 5678 9012 3456"/></label>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:".6rem"}}>
                  <label>Expiry (MM/YY)<input name="cardExpiry" required placeholder="MM/YY"/></label>
                  <label>CVV / CVC<input name="cardCvv" required inputMode="numeric" maxLength={4} placeholder="123"/></label>
                </div>
              </div>
            )}
          </div>
          })}
        </fieldset>
      </div>

      <aside className="summary">
        <p className="eyebrow">YOUR ORDER</p>
        {items.map(p=><p key={p.id}><span>{p.name} × {cart[p.id]}</span><strong>{peso(p.price*cart[p.id])}</strong></p>)}
        <div><span>Promotion</span><strong>{promoDiscount?`−${peso(promoDiscount)}`:peso(0)}</strong></div>
        <p><span>Delivery</span><strong>{shippingFee?peso(shippingFee):"Free"}</strong></p>
        <div><span>Total</span><strong>{peso(Math.max(0,subtotal+shippingFee-promoDiscount))}</strong></div>
        <button className="primary" type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Processing..." : "Place order →"}
        </button>
        <small>All transactions are secured and encrypted.</small>
      </aside>
    </form>
  </section>
}

/* ---------- confirmed ---------- */

function Confirmed({order,go,viewOrder}:{order?:Order|null;go:(p:Page)=>void;viewOrder:(id:string)=>void}){
  if(!order) return <section className="section confirmed">
    <p className="eyebrow">NO ORDER FOUND</p>
    <h1>There’s nothing to show yet.</h1>
    <p>Place an order to see your confirmation here.</p>
    <button className="primary" onClick={()=>go("shop")}>Browse products →</button>
  </section>

  const count=order.items.reduce((n,i)=>n+i.quantity,0)

  return <section className="section confirmed">
    <i>✓</i>
    <p className="eyebrow">ORDER CONFIRMED</p>
    <h1>Your paper goods are being prepared.</h1>
    <p>
      Thank you. Order <strong>{order.id}</strong> · {peso(order.total)} · {count} item{count===1?"":"s"}.
      Estimated delivery: <strong>{new Date(order.estimatedDelivery).toLocaleDateString()}</strong>.
    </p>
    {(order as Order & { paymentDetails?: string }).paymentDetails && (
      <p style={{color:"var(--muted)"}}>
        Payment ({order.paymentMethod}): <strong>{(order as Order & { paymentDetails?: string }).paymentDetails}</strong>
      </p>
    )}
    <button className="primary" onClick={()=>viewOrder(order.id)}>View order details →</button>
    <button className="secondary" onClick={()=>go("shop")}>Keep shopping</button>
  </section>
}

/* ---------- wishlist listing ---------- */

function Listing({title,products:list,empty,open,add,wish,wishes,go}:{title:string;products:Product[];empty:string;open:(id:string)=>void;add:(id:string)=>void;wish:(id:string)=>void;wishes:string[];go:(p:Page)=>void}){
  return <section className="section page">
    <Heading kicker="Saved for later" title={title}/>
    {list.length
      ? <Grid list={list} {...{open,add,wish,wishes}} quickView={()=>{}}/>
      : <Empty text={empty} action={()=>go("shop")}/>}
  </section>
}

/* ---------- account ---------- */

function Account({user,supabase,profile,setProfile,address,setAddress,orders,setOrders,setProducts,onCancelOrder,returnRequests,setReturnRequests,go,viewOrder}:{
  user:User|null
  supabase:SupabaseClient|null
  profile:ProfileInfo
  setProfile:React.Dispatch<React.SetStateAction<ProfileInfo>>
  address:SavedAddress
  setAddress:React.Dispatch<React.SetStateAction<SavedAddress>>
  orders:Order[]
  setOrders:React.Dispatch<React.SetStateAction<Order[]>>
  setProducts:React.Dispatch<React.SetStateAction<Product[]>>
  onCancelOrder:(order:Order,reason:string)=>Promise<void>
  returnRequests:ReturnRequest[]
  setReturnRequests:React.Dispatch<React.SetStateAction<ReturnRequest[]>>
  go:(p:Page)=>void
  viewOrder:(id:string)=>void
}){
  const [tab,setTab]=useState("All")
  const [messages,setMessages]=stored<{id:string;subject:string;body:string;date:string}[]>("paper-messages",[],user?.id ?? "guest")
  const [notice,setNotice]=useState("")
  const [cancelTarget,setCancelTarget]=useState<Order|null>(null)
  const [authMode,setAuthMode]=useState<"signin"|"signup">("signin")
  const [authEmail,setAuthEmail]=useState("")
  const [authPassword,setAuthPassword]=useState("")
  const [authBusy,setAuthBusy]=useState(false)
  const [authError,setAuthError]=useState("")

  const tabs=["All", "To Pay", "To Ship", "To Receive", "Completed", "Return/Refund", "Cancelled", "Messages & support", "Addresses", "Profile"]

  const handleAuth=async (e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    if(!supabase || authBusy) return
    setAuthBusy(true)
    setAuthError("")
    try {
      if(authMode==="signin"){
        const {error}=await supabase.auth.signInWithPassword({email:authEmail.trim(),password:authPassword})
        if(error) setAuthError(error.message)
        else setNotice("Signed in successfully.")
      } else {
        const {error}=await supabase.auth.signUp({email:authEmail.trim(),password:authPassword})
        if(error) setAuthError(error.message)
        else setNotice("Account created! Check your email if confirmation is enabled.")
      }
    } finally {
      setAuthBusy(false)
    }
  }

  const handleSignOut=async ()=>{
    if(!supabase) return
    await supabase.auth.signOut()
    setOrders([])
    setReturnRequests([])
    setProfile({firstName:"",lastName:"",phone:""})
    setAddress({label:"Home",recipient:"",phone:"",street:"",apartment:"",city:"",province:"",postal:""})
    setNotice("Signed out.")
  }

  const handleCancelOrder = (order: Order) => {
    if (!["To Pay", "To Ship"].includes(order.status)) {
      setNotice("This order can no longer be cancelled because it has already been shipped.")
      return
    }
    setCancelTarget(order)
  }

  const submitReturn=async (e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    const orderId = String(f.get("orderId"))
    const targetOrder = orders.find(o => o.id === orderId)
    if (!targetOrder || !["To Receive", "Completed"].includes(targetOrder.status)) {
      setNotice("Only delivered or received orders can be returned.")
      return
    }
    const newReturn:ReturnRequest = {
      id:`RET-${Date.now().toString().slice(-6)}`,
      orderId,
      reason:String(f.get("reason")),
      description:String(f.get("description")),
      status:"Requested",
      createdAt:new Date().toISOString(),
    }
    
    // Create return request
    setReturnRequests(r=>[newReturn,...r])
    
    // Update order status
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: "Return/Refund" } : o))

    if(supabase){
      const {error:retErr}=await createReturnRequestInSupabase(supabase, user?.id ?? null, newReturn)
      if(retErr){
        console.warn("Could not save return request:",retErr)
        setNotice("Your return could not be saved to the store. Please try again.")
        return
      }
      await updateOrderStatusInSupabase(supabase, orderId, "Return/Refund")
    }

    e.currentTarget.reset()
    setNotice("Return/refund request saved and order status updated.")
  }

  const submitMessage=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    setMessages(m=>[{
      id:`MSG-${Date.now().toString().slice(-6)}`,
      subject:String(f.get("subject")),
      body:String(f.get("body")),
      date:new Date().toLocaleDateString("en-PH"),
    },...m])
    e.currentTarget.reset()
    setNotice("Support message saved in this browser.")
  }

  const displayName = profile.firstName || profile.lastName
    ? `${profile.firstName} ${profile.lastName}`.trim()
    : user?.email?.split("@")[0] || "Guest shopper"
  const initials = (profile.firstName || profile.lastName)
    ? `${profile.firstName[0] || ""}${profile.lastName[0] || ""}`.toUpperCase()
    : (user?.email?.slice(0,2) || "GS").toUpperCase()

  const filteredOrders = tab === "All" ? orders : (["To Pay", "To Ship", "To Receive", "Completed", "Return/Refund", "Cancelled"].includes(tab) ? orders.filter(o => o.status === tab) : orders)

  return <section className="section page">
    <Heading kicker="Customer account" title={`Good to see you, ${profile.firstName || user?.email?.split("@")[0] || "there"}.`}/>
    <div className="account">
      <aside>
        <i>{initials}</i>
        <strong>{displayName}</strong>
        <small>{user ? `Signed in · ${user.email}` : isSupabaseConfigured() ? "Guest session (not signed in)" : "Local demo mode"}</small>
        {tabs.map(t=><button className={tab===t?"active":""} key={t} onClick={()=>{setTab(t);setNotice("")}}>{t}</button>)}
        <button onClick={()=>go("wishlist")}>Wishlist</button>
        <button onClick={()=>go("shop")}>Continue shopping</button>
        {user&&<button onClick={handleSignOut}>Sign out</button>}
      </aside>

      <div className="accountContent">
        {notice&&<p className="success">✓ {notice}</p>}
        {cancelTarget&&<CancelOrderDialog
          order={cancelTarget}
          onClose={()=>setCancelTarget(null)}
          onConfirm={async (order,reason)=>{
            await onCancelOrder(order,reason)
            setNotice(`Order ${order.id} has been cancelled.`)
          }}
        />}

        {supabase&&!user&&<div className="address-card" style={{marginBottom:"2rem",marginTop:0}}>
          <strong>{authMode==="signin"?"Sign in to sync your cart, wishlist & orders":"Create a customer account"}</strong>
          <form className="profile-form" style={{marginBottom:0}} onSubmit={handleAuth}>
            <div className="form-grid">
              <label>Email<input type="email" required value={authEmail} onChange={e=>setAuthEmail(e.target.value)} placeholder="you@example.com"/></label>
              <label>Password<input type="password" required minLength={6} value={authPassword} onChange={e=>setAuthPassword(e.target.value)} placeholder="••••••••"/></label>
            </div>
            {authError&&<small style={{color:"var(--terra)"}}>{authError}</small>}
            <div style={{display:"flex",gap:".75rem",flexWrap:"wrap",alignItems:"center"}}>
              <button className="primary" type="submit" disabled={authBusy}>{authBusy?"Please wait...":authMode==="signin"?"Sign in":"Create account"}</button>
              <button type="button" className="secondary" onClick={()=>{setAuthMode(m=>m==="signin"?"signup":"signin");setAuthError("")}}>
                {authMode==="signin"?"Need an account? Sign up":"Already have an account? Sign in"}
              </button>
            </div>
          </form>
          {authMode==="signin"&&<ForgotPassword supabase={supabase} redirectPath="/" initialEmail={authEmail}/>}
        </div>}

        {["All", "To Pay", "To Ship", "To Receive", "Completed", "Return/Refund", "Cancelled"].includes(tab)&&<>
          <Heading kicker={`${tab} Orders`} title={tab === "All" ? "Order history" : `${tab} Orders`}/>
          {filteredOrders.length
            ? filteredOrders.map(o=><article key={o.id}>
                <span>ORDER<strong>{o.id}</strong></span>
                <span>DATE<strong>{new Date(o.createdAt).toLocaleDateString("en-PH",{day:"2-digit",month:"short",year:"numeric"})}</strong></span>
                <span>STATUS<strong>{o.status}</strong></span>
                <span>TOTAL<strong>{peso(o.total)}</strong></span>
                <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",alignItems:"center"}}>
                  {["To Pay", "To Ship"].includes(o.status) && (
                    <button type="button" className="secondary" onClick={()=>handleCancelOrder(o)}>Cancel order</button>
                  )}
                  {o.status === "Cancelled" && (
                    <button type="button" className="secondary" disabled>Cancelled</button>
                  )}
                  {["To Receive", "Completed"].includes(o.status) && (
                    <button type="button" className="secondary" onClick={()=>setTab("Return/Refund")}>Return / Refund</button>
                  )}
                  {o.status === "Return/Refund" && (
                    <button type="button" className="secondary" disabled>Returned</button>
                  )}
                  <button onClick={()=>viewOrder(o.id)}>Details →</button>
                </div>
              </article>)
            : <p>No {tab.toLowerCase()} orders found.</p>}
        </>}

        {tab==="Return/Refund"&&<>
          <h2 style={{marginTop:"2rem"}}>Request a return or refund</h2>
          <p>Received a damaged, wrong, or defective item? Select a delivered order below to submit a return request.</p>
          {orders.filter(o => ["To Receive", "Completed"].includes(o.status)).length===0
            ? <p>You have no delivered orders eligible for a return request right now.</p>
            : <form className="profile-form" onSubmit={submitReturn}>
                <label>Order
                  <select name="orderId" required defaultValue="">
                    <option value="" disabled>Select a delivered order</option>
                    {orders.filter(o => ["To Receive", "Completed"].includes(o.status)).map(o=><option key={o.id} value={o.id}>{o.id} · {peso(o.total)} · {o.status}</option>)}
                  </select>
                </label>
                <label>Reason
                  <select name="reason">
                    <option>Damaged item</option>
                    <option>Wrong item received</option>
                    <option>Missing item</option>
                    <option>Item not as described</option>
                    <option>Changed my mind</option>
                    <option>Other</option>
                  </select>
                </label>
                <label>Describe the issue<textarea name="description" required minLength={8}/></label>
                <button className="primary" type="submit">Submit return request</button>
              </form>}

          <h3>Your requests</h3>
          {returnRequests.length
            ? returnRequests.map(r=><article key={r.id}>
                <span>
                  <strong>{r.id}</strong>
                  <small>Order {r.orderId} · {r.reason}<br/>{r.description}</small>
                </span>
                <strong>{r.status}</strong>
              </article>)
            : <p>No return/refund requests yet.</p>}
        </>}

        {tab==="Messages & support"&&<>
          <h2>Message the Sari School Supplies team</h2>
          <form className="profile-form" onSubmit={submitMessage}>
            <label>Subject<input name="subject" required placeholder="Order, delivery, product question…"/></label>
            <label>Your message<textarea name="body" required minLength={10}/></label>
            <button className="primary" type="submit">Submit message</button>
          </form>
          <h3>Your support requests</h3>
          {messages.length
            ? messages.map(m=><article key={m.id}>
                <span>
                  <strong>{m.subject}</strong>
                  <small>{m.id} · {m.date}<br/>{m.body}</small>
                </span>
                <strong>Open</strong>
              </article>)
            : <p>You have not submitted a support request yet.</p>}
          <p className="disclaimer">Messages are saved locally in this browser prototype; they are not sent to a live support team.</p>
        </>}

        {tab==="Addresses"&&<>
          <h2>Delivery address</h2>
          <form className="profile-form" onSubmit={async e=>{
            e.preventDefault()
            const f=new FormData(e.currentTarget)
            const nextAddress:SavedAddress={
              label:String(f.get("label")),
              recipient:String(f.get("recipient")),
              phone:String(f.get("phone")),
              street:String(f.get("street")),
              apartment:String(f.get("apartment")),
              city:String(f.get("city")),
              province:String(f.get("province")),
              postal:String(f.get("postal")),
            }
            setAddress(nextAddress)
            if(supabase && user){
              await upsertProfileInSupabase(supabase, user.id, profile, nextAddress)
              setNotice("Delivery address saved to your Supabase account.")
            } else {
              setNotice("Delivery address saved in this browser.")
            }
          }}>
            <div className="form-grid">
              <label>Address label<input name="label" required defaultValue={address.label}/></label>
              <label>Recipient name<input name="recipient" required defaultValue={address.recipient}/></label>
              <label>Phone number<input name="phone" required defaultValue={address.phone}/></label>
              <label>Street address<input name="street" required defaultValue={address.street}/></label>
              <label>Apartment / unit<input name="apartment" defaultValue={address.apartment}/></label>
              <label>City / municipality<input name="city" required defaultValue={address.city}/></label>
              <label>Province<input name="province" required defaultValue={address.province}/></label>
              <label>Postal code<input name="postal" required defaultValue={address.postal}/></label>
            </div>
            <button className="primary" type="submit">Save address</button>
          </form>
          {address.street&&<div className="address-card">
            <span>{address.label}</span>
            <strong>{address.recipient}</strong>
            <p>{address.street}{address.apartment?`, ${address.apartment}`:""}<br/>{address.city}, {address.province} {address.postal}<br/>{address.phone}</p>
            <button onClick={()=>{setAddress({label:"Home",recipient:"",phone:"",street:"",apartment:"",city:"",province:"",postal:""});setNotice("Saved address removed.")}}>Remove address</button>
          </div>}
        </>}

        {tab==="Profile"&&<>
          <h2>Profile settings</h2>
          <form className="profile-form" onSubmit={async e=>{
            e.preventDefault()
            const f=new FormData(e.currentTarget)
            const nextProfile:ProfileInfo={
              firstName:String(f.get("firstName")),
              lastName:String(f.get("lastName")),
              phone:String(f.get("phone")),
            }
            setProfile(nextProfile)
            if(supabase && user){
              await upsertProfileInSupabase(supabase, user.id, nextProfile, address)
              setNotice("Profile changes saved to your Supabase account.")
            } else {
              setNotice("Profile changes saved in this browser.")
            }
          }}>
            <div className="form-grid">
              <label>First name<input name="firstName" required defaultValue={profile.firstName}/></label>
              <label>Last name<input name="lastName" required defaultValue={profile.lastName}/></label>
              <label>Phone number<input name="phone" defaultValue={profile.phone}/></label>
            </div>
            <button className="primary" type="submit">Save changes</button>
          </form>
        </>}
      </div>
    </div>
    <p className="disclaimer">Account, address, support, and return information is stored only in this browser. Authentication, live order tracking, and payment/refund processing require a backend integration.</p>
  </section>
}

/* ---------- Order Details ---------- */

function OrderDetail({order,go,onCancelOrder,onRequestReturn}:{
  order?:OrderWithCancel|null
  go:(p:Page)=>void
  onCancelOrder?:(order:Order,reason:string)=>Promise<void>
  onRequestReturn?:(order:Order,reason:string,description:string)=>Promise<void>
}){
  const [showReturnForm,setShowReturnForm]=useState(false)
  const [returnReason,setReturnReason]=useState("Damaged item")
  const [returnDesc,setReturnDesc]=useState("")
  const [submitting,setSubmitting]=useState(false)
  const [showCancel,setShowCancel]=useState(false)

  if(!order) return <section className="section page"><Empty text="Order not found." action={()=>go("account")}/></section>

  const canCancel = ["To Pay", "To Ship"].includes(order.status)
  const canReturn = ["To Receive", "Completed"].includes(order.status)

  return <section className="section page">
    <button className="secondary" onClick={()=>go("account")} style={{marginBottom:"2rem"}}>← Back to Orders</button>
    <div className="heading">
      <div>
        <p className="eyebrow">Order {order.id}</p>
        <h2>Order details</h2>
        <p style={{color:"var(--muted)",marginTop:".5rem"}}>Placed on {new Date(order.createdAt).toLocaleDateString("en-PH", {dateStyle:"long"})}</p>
      </div>
      <div style={{textAlign:"right",display:"flex",flexDirection:"column",alignItems:"flex-end",gap:".75rem"}}>
        <span style={{display:"inline-block", padding:".5rem 1rem", background:"var(--sage)", borderRadius:"2rem", fontSize:".8rem", fontWeight:700}}>{order.status}</span>
        {canCancel && onCancelOrder && (
          <button type="button" className="secondary" onClick={()=>setShowCancel(true)}>
            Cancel order
          </button>
        )}
        {order.status === "Cancelled" && (
          <button type="button" className="secondary" disabled>
            Cancelled
          </button>
        )}
        {canReturn && onRequestReturn && (
          <button type="button" className="secondary" onClick={()=>setShowReturnForm(v=>!v)}>
            {showReturnForm ? "Close return form" : "Return damaged / wrong item"}
          </button>
        )}
        {order.status === "Return/Refund" && (
          <button type="button" className="secondary" disabled>
            Returned
          </button>
        )}
      </div>
    </div>

    {showCancel && canCancel && onCancelOrder && (
      <CancelOrderDialog order={order} onClose={()=>setShowCancel(false)} onConfirm={onCancelOrder}/>
    )}

    {order.status === "Cancelled" && order.cancelReason && (
      <p style={{marginBottom:"1.5rem",padding:"1rem 1.25rem",border:"1px solid var(--line)",borderRadius:".4rem"}}>
        <strong>Reason for cancellation:</strong> {order.cancelReason}
      </p>
    )}

    {showReturnForm && canReturn && onRequestReturn && (
      <form
        className="profile-form"
        style={{marginBottom:"2rem",padding:"1.5rem",border:"1px solid var(--line)",borderRadius:".4rem"}}
        onSubmit={async (e) => {
          e.preventDefault()
          if (submitting) return
          setSubmitting(true)
          try {
            await onRequestReturn(order, returnReason, returnDesc.trim())
            setReturnDesc("")
            setShowReturnForm(false)
          } finally {
            setSubmitting(false)
          }
        }}
      >
        Request a return / refund for {order.id}
        <label>Reason
          <select value={returnReason} onChange={e=>setReturnReason(e.target.value)}>
            <option>Damaged item</option>
            <option>Wrong item received</option>
            <option>Missing item</option>
            <option>Item not as described</option>
            <option>Other</option>
          </select>
        </label>
        <label>Describe the damage or issue
          <textarea
            required
            minLength={8}
            value={returnDesc}
            onChange={e=>setReturnDesc(e.target.value)}
            placeholder="Please describe what was damaged or wrong with your order..."
          />
        </label>
        <button className="primary" type="submit" disabled={submitting}>
          {submitting ? "Submitting..." : "Submit return request"}
        </button>
      </form>
    )}

    <div className="cartLayout">
      <div>
        {/* Timeline */}
        <div style={{marginBottom:"2rem", padding:"1.5rem", border:"1px solid var(--line)", borderRadius:".4rem"}}>
          <h3 style={{margin:"0 0 1rem", font:"400 1.2rem 'DM Serif Display'"}}>Tracking Timeline</h3>
          <div style={{display:"flex", flexDirection:"column", gap:".8rem"}}>
            <div style={{display:"flex", alignItems:"center", gap:"1rem"}}>
              <div style={{width:"1rem", height:"1rem", borderRadius:"50%", background:"var(--green)"}}></div>
              <div><strong>Order Placed</strong><br/><small style={{color:"var(--muted)"}}>{new Date(order.createdAt).toLocaleString()}</small></div>
            </div>
            {order.status !== "To Pay" && order.status !== "Cancelled" && (
              <div style={{display:"flex", alignItems:"center", gap:"1rem"}}>
                <div style={{width:"1rem", height:"1rem", borderRadius:"50%", background:"var(--green)"}}></div>
                <div><strong>Processing</strong><br/><small style={{color:"var(--muted)"}}>Preparing your items</small></div>
              </div>
            )}
            {order.status === "To Receive" || order.status === "Completed" ? (
              <div style={{display:"flex", alignItems:"center", gap:"1rem"}}>
                <div style={{width:"1rem", height:"1rem", borderRadius:"50%", background:"var(--green)"}}></div>
                <div><strong>Shipped</strong><br/><small style={{color:"var(--muted)"}}>On the way</small></div>
              </div>
            ) : null}
            {order.status === "Completed" && (
              <div style={{display:"flex", alignItems:"center", gap:"1rem"}}>
                <div style={{width:"1rem", height:"1rem", borderRadius:"50%", background:"var(--green)"}}></div>
                <div><strong>Delivered</strong><br/><small style={{color:"var(--muted)"}}>Enjoy your items!</small></div>
              </div>
            )}
          </div>
          <p style={{marginTop:"1.5rem", fontSize:".75rem", color:"var(--terra)"}}>
            <strong>Estimated Delivery:</strong> {new Date(order.estimatedDelivery).toLocaleDateString("en-PH", {weekday:'long', year:'numeric', month:'long', day:'numeric'})}
          </p>
        </div>

        <h3 style={{font:"400 1.5rem 'DM Serif Display'", marginBottom:"1rem"}}>Items</h3>
        {order.items.map(item => (
          <article key={item.productId} className="cartItem">
            <img src={item.image} alt={item.name}/>
            <div>
              <h3>{item.name}</h3>
              <p style={{fontSize:".8rem", color:"var(--muted)"}}>Qty: {item.quantity} × {peso(item.unitPrice)}</p>
            </div>
            <aside><strong>{peso(item.quantity * item.unitPrice)}</strong></aside>
          </article>
        ))}
      </div>

      <aside className="summary">
        <p className="eyebrow">SUMMARY</p>
        <p><span>Subtotal</span><strong>{peso(order.subtotal)}</strong></p>
        <p><span>Shipping ({order.shippingMethod})</span><strong>{order.shippingFee ? peso(order.shippingFee) : "Free"}</strong></p>
        {order.discount > 0 && <p><span>Discount</span><strong>−{peso(order.discount)}</strong></p>}
        <div><span>Total</span><strong>{peso(order.total)}</strong></div>
        
        <h3 style={{font:"400 1.2rem 'DM Serif Display'", marginTop:"2rem", marginBottom:".5rem"}}>Delivery Address</h3>
        <p style={{fontSize:".8rem", lineHeight:1.6, color:"var(--muted)"}}>
          <strong>{order.address.firstName} {order.address.lastName}</strong><br/>
          {order.address.street}<br/>
          {order.address.city}, {order.address.province} {order.address.postal}<br/>
          {order.address.phone}<br/>
          {order.address.email}
        </p>

        <h3 style={{font:"400 1.2rem 'DM Serif Display'", marginTop:"1.5rem", marginBottom:".5rem"}}>Payment Method</h3>
        <p style={{fontSize:".8rem", color:"var(--muted)"}}>
          {order.paymentMethod}
          {(order as Order & { paymentDetails?: string }).paymentDetails && (
            <><br/><strong>{(order as Order & { paymentDetails?: string }).paymentDetails}</strong></>
          )}
        </p>
      </aside>
    </div>
  </section>
}

/* ---------- support ---------- */

function Support({scope}:{scope:string}){
  const [sent,setSent]=useState(false),[requests,setRequests]=stored<{id:string;subject:string}[]>("paper-support",[],scope)
  const submit=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    setRequests(r=>[{id:`SR-${Date.now().toString().slice(-5)}`,subject:String(f.get("subject"))},...r])
    e.currentTarget.reset()
    setSent(true)
  }
  return <section className="section page">
    <div className="pageTitle left">
      <p className="eyebrow">SARI SCHOOL SUPPLIES SUPPORT</p>
      <h1>How can we help?</h1>
      <p>Ask about products, deliveries, returns, or finding the right supplies.</p>
    </div>
    <div className="support">
      <form onSubmit={submit}>
        <h2>Send a request</h2>
        {sent&&<p className="success">✓ Request received. We’ll be in touch soon.</p>}
        <label>Your name<input required/></label>
        <label>Email<input required type="email"/></label>
        <label>Subject
          <select name="subject" required defaultValue="">
            <option value="" disabled>Choose a topic</option>
            <option>Product question</option>
            <option>Order and delivery</option>
            <option>Return or exchange</option>
          </select>
        </label>
        <label>How can we help?<textarea required rows={5}/></label>
        <button className="primary">Send request →</button>
      </form>
      <aside>
        <h2>Request history</h2>
        {requests.length
          ? requests.map(r=><p key={r.id}><span><strong>{r.subject}</strong><small>{r.id} · Just now</small></span><b>Open</b></p>)
          : <div className="emptyMini">No support requests yet.</div>}
      </aside>
    </div>
  </section>
}

/* ---------- reviews ---------- */

interface CustomerReview {
  id: string
  name: string
  rating: number
  body: string
  date: string
  verified?: boolean
  isLocal?: boolean
}

function getSeedReviews(product: Product): CustomerReview[] {
  return [
    {
      id: `seed-${product.id}-1`,
      name: "Camille R.",
      rating: 5,
      body: `Super satisfied with the ${product.name}! Quality is sturdy, neatly packed, and arrived fast.`,
      date: "Nov 28, 2026",
      verified: true,
    },
    {
      id: `seed-${product.id}-2`,
      name: "Joshua M.",
      rating: 5,
      body: "Exact item as shown in the photos. Great value for school and daily desk organization.",
      date: "Dec 02, 2026",
      verified: true,
    },
    {
      id: `seed-${product.id}-3`,
      name: "Bea S.",
      rating: 4,
      body: "Good quality and well-packaged. Will definitely order again from Sari School Supplies.",
      date: "Dec 05, 2026",
      verified: true,
    },
  ]
}

function Reviews({product,supabase,user}:{product:Product;supabase:SupabaseClient|null;user:User|null}){
  const key=`paper-reviews-${product.id}`
  const [localReviews,setLocalReviews]=stored<CustomerReview[]>(key,[])
  const [remoteReviews,setRemoteReviews]=useState<CustomerReview[]>([])
  const [starFilter,setStarFilter]=useState<number|0>(0)
  const [rating,setRating]=useState(5),[submitted,setSubmitted]=useState(false)

  useEffect(()=>{
    if(!supabase) return
    let active=true
    const loadRemoteReviews=async ()=>{
      try {
        const {data,error}=await supabase
          .from("product_reviews")
          .select("*")
          .eq("product_id",product.id)
          .order("created_at",{ascending:false})
        if(!active || error || !data) return
        setRemoteReviews(
          data.map((row:Record<string,unknown>)=>({
            id:String(row.id),
            name:String(row.customer_name || row.user_name || "Verified Buyer"),
            rating:Number(row.rating || 5),
            body:String(row.comment || row.body || ""),
            date:row.created_at ? new Date(String(row.created_at)).toLocaleDateString("en-PH",{month:"short",day:"2-digit",year:"numeric"}) : "Recent",
            verified:true,
          }))
        )
      } catch {}
    }
    void loadRemoteReviews()
    return ()=>{active=false}
  },[supabase,product.id])

  const allReviews = useMemo(() => {
    const seed = getSeedReviews(product)
    const seen = new Set<string>()
    const merged: CustomerReview[] = []
    for (const r of [...remoteReviews, ...localReviews, ...seed]) {
      if (!seen.has(r.id)) {
        seen.add(r.id)
        merged.push(r)
      }
    }
    return merged
  }, [remoteReviews, localReviews, product])

  const filteredReviews = useMemo(() => {
    return starFilter === 0 ? allReviews : allReviews.filter(r => r.rating === starFilter)
  }, [allReviews, starFilter])

  const submit=async (e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    const reviewerName = String(f.get("name")).trim()
    const reviewBody = String(f.get("body")).trim()
    const newRev: CustomerReview = {
      id:`REV-${Date.now()}`,
      name:reviewerName,
      rating,
      body:reviewBody,
      date:new Date().toLocaleDateString("en-PH",{month:"short",day:"2-digit",year:"numeric"}),
      verified:Boolean(user),
      isLocal:true,
    }
    setLocalReviews(r=>[newRev,...r])
    if(supabase){
      try {
        await supabase.from("product_reviews").insert({
          product_id: product.id,
          user_id: user?.id ?? null,
          customer_name: reviewerName,
          rating,
          comment: reviewBody,
        })
      } catch {}
    }
    e.currentTarget.reset()
    setRating(5)
    setSubmitted(true)
  }

  const deleteReview = (id: string) => {
    if(confirm("Are you sure you want to delete this review?")) {
      setLocalReviews(r => r.filter(rev => rev.id !== id))
    }
  }

  const averageRating = useMemo(() => {
    const extraCount = remoteReviews.length + localReviews.length
    if(extraCount === 0) return product.rating
    const sum = [...remoteReviews, ...localReviews].reduce((acc, rev) => acc + rev.rating, 0)
    return Number(((sum + (product.rating * product.reviews)) / (extraCount + product.reviews)).toFixed(1))
  }, [remoteReviews, localReviews, product])

  return <section className="reviews">
    <h2>Customer reviews</h2>
    <p className="review-summary">★ {averageRating} / 5 <span>Based on {product.reviews + remoteReviews.length + localReviews.length} ratings</span></p>

    <div style={{display:"flex",gap:".5rem",flexWrap:"wrap",marginBottom:"1.25rem"}}>
      <button type="button" className={starFilter===0?"primary":"secondary"} onClick={()=>setStarFilter(0)}>All ({allReviews.length})</button>
      {[5,4,3,2,1].map(star=>(
        <button
          type="button"
          key={star}
          className={starFilter===star?"primary":"secondary"}
          onClick={()=>setStarFilter(star)}
        >
          {star} ★ ({allReviews.filter(r=>r.rating===star).length})
        </button>
      ))}
    </div>

    <div className="review-list" style={{marginBottom:"2rem"}}>
      {filteredReviews.length
        ? filteredReviews.map(r=><article key={r.id}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:".5rem",flexWrap:"wrap"}}>
              <div>
                <strong>{r.name}</strong>
                {r.verified && <small style={{marginLeft:".5rem",padding:".15rem .5rem",background:"var(--sage)",borderRadius:"1rem",fontSize:".7rem"}}>✓ Verified Purchase</small>}
              </div>
              <span>{"★".repeat(r.rating)}{"☆".repeat(5-r.rating)}</span>
            </div>
            <small>
              {r.date}
              {r.isLocal && (
                <button type="button" onClick={()=>deleteReview(r.id)} style={{background:"none", border:"none", color:"var(--terra)", cursor:"pointer", marginLeft:"1rem", textDecoration:"underline"}}>Delete</button>
              )}
            </small>
            <p>{r.body}</p>
          </article>)
        : <p>No {starFilter > 0 ? `${starFilter}-star ` : ""}reviews yet.</p>}
    </div>

    <form onSubmit={submit}>
      <h3>Write a review</h3>
      <label>Your name<input name="name" required maxLength={60} placeholder="Your name"/></label>
      <label>Your rating
        <select value={rating} onChange={e=>setRating(Number(e.target.value))}>
          {[5,4,3,2,1].map(n=><option key={n} value={n}>{"★".repeat(n)} ({n}/5)</option>)}
        </select>
      </label>
      <label>Your review<textarea name="body" required minLength={8} maxLength={500} placeholder="Share your experience with this product..."/></label>
      <button className="secondary" type="submit">Submit review</button>
      {submitted&&<small className="success">Thank you! Your review has been posted.</small>}
    </form>
  </section>
}

/* ---------- help ---------- */

function HelpPage({go}:{go:(p:Page)=>void}){
  const faqs=[
    ["How much is delivery?","Standard delivery is ₱120 for orders under ₱1,500 and free above that threshold in this demo."],
    ["How long does delivery take?","Standard delivery is estimated at 2–4 business days. Express delivery is a demo option estimated at 1–2 business days."],
    ["Can I pick up my order?","Yes. Choose Store pickup during demo checkout. Branch availability is not connected to a live system."],
    ["How do coupon codes work?","Try WELCOME10 or SARI10 for 10% off, or SCHOOL20 for 20% off. Demo codes require a ₱100 subtotal."],
    ["Can I request a return?","Open your account and choose Returns & refunds to submit a demo request. No real refund is processed."],
    ["What payment methods are accepted?","We accept Cash on Delivery (COD), GCash, Maya, and Credit/Debit Cards."],
  ]
  return <section className="section page">
    <div className="pageTitle left">
      <p className="eyebrow">SARI SCHOOL SUPPLIES HELP</p>
      <h1>Frequently asked questions</h1>
      <p>Quick answers about shopping, delivery, payments, and returns.</p>
    </div>
    <div className="faq-list">
      {faqs.map(([q,a])=><details key={q}><summary>{q}<span>＋</span></summary><p>{a}</p></details>)}
    </div>
    <div className="faq-cta">
      <h2>Still need a hand?</h2>
      <p>Send the Sari School Supplies team a demo support request.</p>
      <button className="primary" onClick={()=>go("support")}>Contact support →</button>
    </div>
  </section>
}

/* ---------- overlays ---------- */

function QuickView({product,close,add,open}:{product:Product;close:()=>void;add:(id:string)=>void;open:(id:string)=>void}){
  return <div className="overlay" role="presentation" onClick={close}>
    <section className="quick-modal" role="dialog" aria-modal="true" aria-label={`Quick view ${product.name}`} onClick={e=>e.stopPropagation()}>
      <button className="modal-close" onClick={close} aria-label="Close">×</button>
      <img src={product.image} alt={product.name}/>
      <div>
        <p className="eyebrow">{product.category}</p>
        <h2>{product.name}</h2>
        <p className="rating">★ <span>{product.rating} ({product.reviews} reviews)</span></p>
        <strong className="modal-price">{peso(product.price)}</strong>
        <p>{product.description}</p>
        <p className="modal-stock">{stockLabel(product.stock)}</p>
        <button className="primary" disabled={product.stock<=0} onClick={()=>add(product.id)}>{product.stock===0?"Out of stock":"Add to cart"}</button>
        <button className="secondary" onClick={()=>{close();open(product.id)}}>View full details</button>
      </div>
    </section>
  </div>
}

function MiniCart({products,items,cart,setCartQty,subtotal,close,go}:{products:Product[];items:Product[];cart:Cart;setCartQty:(id:string,q:number)=>void;subtotal:number;close:()=>void;go:(p:Page)=>void}){
  const delivery=subtotal>=1500?0:120
  
  const updateQty = (id: string, q: number) => {
    const product = products.find(p => p.id === id)
    if(!product) return
    if(q > product.stock) {
      alert(`Only ${product.stock} available.`)
      return
    }
    setCartQty(id, q)
  }

  return <div className="drawer-backdrop" onClick={close}>
    <aside className="mini-cart" role="dialog" aria-modal="true" aria-label="Shopping cart" onClick={e=>e.stopPropagation()}>
      <div className="drawer-head">
        <h2>Your cart ({Object.values(cart).reduce((a,b)=>a+b,0)})</h2>
        <button onClick={close} aria-label="Close cart">×</button>
      </div>
      {items.length
        ? <>
            <div className="drawer-items">
              {items.map(p=><article key={p.id}>
                <img src={p.image} alt={p.name}/>
                <div>
                  <strong>{p.name}</strong>
                  <small>{peso(p.price)}</small>
                  <div className="qty">
                    <button onClick={()=>updateQty(p.id, Math.max(0,(cart[p.id]||0)-1))}>−</button>
                    <b>{cart[p.id]}</b>
                    <button onClick={()=>updateQty(p.id, (cart[p.id]||0)+1)}>＋</button>
                  </div>
                </div>
                <button className="remove-mini" onClick={()=>setCartQty(p.id, 0)}>Remove</button>
              </article>)}
            </div>
            <div className="drawer-total">
              <p><span>Subtotal</span><strong>{peso(subtotal)}</strong></p>
              <p><span>Delivery</span><strong>{delivery?peso(delivery):"Free"}</strong></p>
              <button className="primary" onClick={()=>{close();go("cart")}}>View cart & checkout</button>
              <button className="secondary" onClick={()=>{close();go("shop")}}>Continue shopping</button>
            </div>
          </>
        : <div className="drawer-empty">
            <p>Your cart is empty.</p>
            <button className="primary" onClick={()=>{close();go("shop")}}>Shop products</button>
          </div>}
    </aside>
  </div>
}

/* ---------- newsletter / empty / footer ---------- */

function Newsletter(){
  const [email,setEmail]=useState(""),[done,setDone]=useState(false)
  const [subscribers,setSubscribers]=stored<string[]>("paper-newsletter",[])
  return <section className="newsletter">
    <div>
      <p className="eyebrow">STAY INSPIRED</p>
      <h2>A little organization, delivered.</h2>
      <p>New stationery, desk ideas, and store offers from Sari School Supplies.</p>
      {done
        ? <p className="success">✓ You’re on the list. Welcome!</p>
        : <form onSubmit={e=>{
            e.preventDefault()
            if(!subscribers.includes(email.toLowerCase())) setSubscribers(a=>[...a,email.toLowerCase()])
            setDone(true)
          }}>
            <input type="email" required placeholder="Your email address" value={email} onChange={e=>setEmail(e.target.value)}/>
            <button className="primary">Join the list</button>
          </form>}
      <small>Prototype only: subscriptions are saved in this browser, not emailed to a mailing service.</small>
    </div>
  </section>
}

function Empty({text,action}:{text:string;action:()=>void}){
  return <div className="empty">
    <i>▱</i>
    <h2>Make space for good work.</h2>
    <p>{text}</p>
    <button className="primary" onClick={action}>Browse products →</button>
  </div>
}

function Footer({go,cat}:{go:(p:Page)=>void;cat:(c:string)=>void}){
  return <footer>
    <div>
      <section>
        <Logo go={()=>go("home")}/>
        <p>Everyday paper goods for clearer desks, better notes, and work that stays organized.</p>
      </section>
      <section>
        <strong>Shop</strong>
        {categories.map(c=><button key={c} onClick={()=>cat(c)}>{c}</button>)}
      </section>
      <section>
        <strong>Help</strong>
        <button onClick={()=>go("support")}>Customer support</button>
        <button onClick={()=>go("account")}>Order history</button>
        <button onClick={()=>go("help")}>FAQ & delivery information</button>
        <button onClick={()=>go("help")}>Returns policy</button>
      </section>
      <section>
        <strong>Notes from Sari School Supplies</strong>
        <p>Useful finds and better-desk ideas, occasionally.</p>
        <button onClick={()=>document.querySelector(".newsletter")?.scrollIntoView({behavior:"smooth"})}>Join our newsletter ↓</button>
        <button onClick={()=>go("support")}>Contact us</button>
        <a href="/admin" style={{textAlign:"left"}}>Admin dashboard →</a>
      </section>
    </div>
    <small>© 2025 Sari School Supplies · A Sari-Smart department　 Prototype storefront · Local demo data</small>
  </footer>
}
