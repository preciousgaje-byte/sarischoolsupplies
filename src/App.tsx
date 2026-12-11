import { Component, FormEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { categories, categoryDescriptions, peso, products, Product, stockLabel } from "./data"

type Page = "home"|"shop"|"product"|"cart"|"checkout"|"confirmed"|"wishlist"|"account"|"support"|"help"|"order-detail"
type Cart = Record<string,number>

type OrderStatus = "To Pay" | "To Ship" | "To Receive" | "Completed" | "Cancelled" | "Return/Refund"
type PaymentMethod = "Cash on delivery" | "GCash — demo only" | "Credit / debit card — demo only"
type ShippingMethod = "standard" | "express" | "pickup"

type OrderItem = {
  productId: string
  name: string
  image: string
  unitPrice: number
  quantity: number
}

type Order = {
  id: string
  createdAt: string
  estimatedDelivery: string
  status: OrderStatus
  paymentMethod: PaymentMethod
  shippingMethod: ShippingMethod
  shippingFee: number
  discount: number
  subtotal: number
  total: number
  address: {
    email: string
    firstName: string
    lastName: string
    phone: string
    street: string
    city: string
    province: string
    postal: string
  }
  items: OrderItem[]
  paymentStatus: "Pending" | "Pay on delivery"
}

type ReturnRequest = {
  id: string
  orderId: string
  reason: string
  description: string
  status: "Requested" | "Under review" | "Approved" | "Rejected" | "Refunded"
  createdAt: string
}

/* ---------- helpers ---------- */

const I = ({n}:{n:string}) => <span className="icon" aria-hidden="true">{n}</span>

function stored<T>(key:string, initial:T) {
  const [value,setValue]=useState<T>(()=>{
    try {
      const raw = localStorage.getItem(key)
      if (!raw) return initial
      const parsed = JSON.parse(raw)
      return parsed == null ? initial : (parsed as T)
    } catch { return initial }
  })
  useEffect(()=>{ try { localStorage.setItem(key,JSON.stringify(value)) } catch {} },[key,value])
  return [value,setValue] as const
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

export default function App(){
  const [page,setPage]=useState<Page>("home"),[chosen,setChosen]=useState(products[0].id),[menu,setMenu]=useState(false)
  const [category,setCategory]=useState("All"),[search,setSearch]=useState(""),[toast,setToast]=useState("")
  const [cart,setCart]=stored<Cart>("paper-cart",{}),[wishes,setWishes]=stored<string[]>("paper-wishes",[])
  const [orders,setOrders]=stored<Order[]>("paper-orders-v4",[])
  const [returnRequests,setReturnRequests]=stored<ReturnRequest[]>("paper-returns-v4",[])
  const [selectedOrderId,setSelectedOrderId]=useState<string|null>(null)
  const [confirmedOrderId,setConfirmedOrderId]=useState<string|null>(null)
  const [quickProduct,setQuickProduct]=useState<Product|null>(null),[miniCartOpen,setMiniCartOpen]=useState(false)
  const [promoCode,setPromoCode]=useState(""),[promoDiscount,setPromoDiscount]=useState(0)
  const [searchFocused,setSearchFocused]=useState(false),[recentSearches,setRecentSearches]=stored<string[]>("paper-recent-searches",[]),[noticeOpen,setNoticeOpen]=useState(false)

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
  const add=(id:string,q=1)=>{
    const product=products.find(p=>p.id===id)
    if(!product) return
    const currentQty=cart[id]||0
    if(currentQty+q > product.stock){
      setToast("Cannot add more. Not enough stock.")
      return
    }
    setCart(c=>({...c,[id]:(c[id]||0)+q}))
    setToast("Added to your cart")
  }
  const wish=(id:string)=>{setWishes(w=>w.includes(id)?w.filter(x=>x!==id):[...w,id]);setToast(wishes.includes(id)?"Removed from wishlist":"Saved to wishlist")}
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

    <main>
      <Boundary>
        {page==="home"&&<Home go={go} cat={cat} open={open} add={add} wish={wish} wishes={wishes} quickView={setQuickProduct}/>}
        {page==="shop"&&<Shop category={category} setCategory={setCategory} search={search} setSearch={setSearch} open={open} add={add} wish={wish} wishes={wishes} quickView={setQuickProduct}/>}
        {page==="product"&&<Detail product={products.find(p=>p.id===chosen)!} add={add} wish={wish} saved={wishes.includes(chosen)} open={open}/>}
        {page==="cart"&&<CartPage cart={cart} setCart={setCart} items={items} subtotal={subtotal} go={go} promoCode={promoCode} setPromoCode={setPromoCode} promoDiscount={promoDiscount} setPromoDiscount={setPromoDiscount}/>}
        {page==="checkout"&&<Checkout
          items={items}
          cart={cart}
          subtotal={subtotal}
          promoDiscount={promoDiscount}
          done={(order)=>{
            setOrders(o=>[order,...o])
            setConfirmedOrderId(order.id)
            setCart({})
            setPromoCode("")
            setPromoDiscount(0)
            go("confirmed")
          }}
        />}
        {page==="confirmed"&&<Confirmed order={confirmedOrder} go={go} viewOrder={viewOrder}/>}
        {page==="wishlist"&&<Listing title="Your wishlist" products={products.filter(p=>wishes.includes(p.id))} empty="Save stationery you love and find it here whenever you’re ready." open={open} add={add} wish={wish} wishes={wishes} go={go}/>}
        {page==="account"&&<Account 
          orders={orders} 
          setOrders={setOrders}
          returnRequests={returnRequests} 
          setReturnRequests={setReturnRequests} 
          go={go} 
          viewOrder={viewOrder}
        />}
        {page==="order-detail"&&<OrderDetail order={activeOrder} go={go} />}
        {page==="support"&&<Support/>}
        {page==="help"&&<HelpPage go={go}/>}
      </Boundary>
    </main>

    <Footer go={go} cat={cat}/>

    {quickProduct&&<QuickView product={quickProduct} close={()=>setQuickProduct(null)} add={(id)=>{add(id);setQuickProduct(null)}} open={open}/>}
    {miniCartOpen&&<MiniCart items={items} cart={cart} setCart={setCart} subtotal={subtotal} close={()=>setMiniCartOpen(false)} go={go}/>}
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

function Home({go,cat,open,add,wish,wishes,quickView}:{go:(p:Page)=>void;cat:(c:string)=>void;open:(id:string)=>void;add:(id:string)=>void;wish:(id:string)=>void;wishes:string[];quickView:(p:Product)=>void}){
 return <>
  <section className="hero">
    <div>
      <p className="eyebrow">SARI SCHOOL SUPPLIES</p>
      <p className="tag">WRITE · FILE · ORGANIZE</p>
      <h1>Give every idea <em>a place </em></h1>
      <div className="cta"><button className="primary" onClick={()=>go("shop")}>Shop the collection <I n="→"/></button><button className="link" onClick={()=>cat("Notebooks")}>Browse notebooks</button></div>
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

function Shop({category,setCategory,search,setSearch,open,add,wish,wishes,quickView}:{category:string;setCategory:(v:string)=>void;search:string;setSearch:(v:string)=>void;open:(id:string)=>void;add:(id:string)=>void;wish:(id:string)=>void;wishes:string[];quickView:(p:Product)=>void}){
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
  ),[category,search,sort,stockOnly,saleOnly])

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

function Detail({product,add,wish,saved,open}:{product:Product;add:(id:string,q:number)=>void;wish:(id:string)=>void;saved:boolean;open:(id:string)=>void}){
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
        <Reviews product={product}/>
      </div>
    </div>
    {related.length>0&&<div className="related"><Heading kicker="Pair it with" title="You may also like."/><Grid list={related} open={open} add={id=>add(id,1)} wish={wish} wishes={[]} quickView={()=>{}}/></div>}
  </section>
}

/* ---------- cart ---------- */

function CartPage({cart,setCart,items,subtotal,go,promoCode,setPromoCode,promoDiscount,setPromoDiscount}:{cart:Cart;setCart:React.Dispatch<React.SetStateAction<Cart>>;items:Product[];subtotal:number;go:(p:Page)=>void;promoCode:string;setPromoCode:(v:string)=>void;promoDiscount:number;setPromoDiscount:(v:number)=>void}){
  const update=(id:string,q:number)=>{
    const product=products.find(p=>p.id===id)
    if(!product) return
    if(q > product.stock){
      alert(`Only ${product.stock} in stock.`)
      return
    }
    setCart(c=>{const n={...c};q?n[id]=q:delete n[id];return n})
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
    <small>This prototype does not process live payments.</small>
  </aside>
}

/* ---------- checkout ---------- */

function Checkout({items,cart,subtotal,promoDiscount,done}:{items:Product[];cart:Cart;subtotal:number;promoDiscount:number;done:(order:Order)=>void}){
  const [shipping,setShipping]=useState<ShippingMethod>("standard")
  const [payment,setPayment]=useState<PaymentMethod>("Cash on delivery")
  const [isSubmitting, setIsSubmitting] = useState(false)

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

      done({
        id:`PS-${Math.floor(10000+Math.random()*89999)}`,
        createdAt: now.toISOString(),
        estimatedDelivery: estDelivery.toISOString(),
        status:"To Pay",
        paymentMethod:payment,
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

  const paymentOptions:PaymentMethod[]=["Cash on delivery","GCash — demo only","Credit / debit card — demo only"]

  return <section className="section page">
    <Heading kicker="Secure checkout" title="Delivery details"/>
    <form className="checkout" onSubmit={submit}>
      <div>
        <fieldset>
          <legend>01　Contact information</legend>
          <label>Email address<input name="email" required type="email" placeholder="you@example.com"/></label>
          <div>
            <label>First name<input name="firstName" required/></label>
            <label>Last name<input name="lastName" required/></label>
          </div>
          <label>Mobile number<input name="phone" required minLength={10}/></label>
        </fieldset>

        <fieldset>
          <legend>02　Delivery address</legend>
          <label>Street address<input name="street" required/></label>
          <div>
            <label>City<input name="city" required/></label>
            <label>Province<input name="province" required/></label>
          </div>
          <label>Postal code<input name="postal" required pattern="[0-9]{4}"/></label>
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
          {paymentOptions.map(m=><label className="payment" key={m}>
            <input type="radio" name="pay" checked={payment===m} onChange={()=>setPayment(m)}/>
            {m}
          </label>)}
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
        <small>This is a demo checkout; no payment will be processed.</small>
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

function Account({orders,setOrders,returnRequests,setReturnRequests,go,viewOrder}:{
  orders:Order[]
  setOrders:React.Dispatch<React.SetStateAction<Order[]>>
  returnRequests:ReturnRequest[]
  setReturnRequests:React.Dispatch<React.SetStateAction<ReturnRequest[]>>
  go:(p:Page)=>void
  viewOrder:(id:string)=>void
}){
  const [tab,setTab]=useState("All")
  const [profile,setProfile]=stored<{firstName:string;lastName:string;phone:string}>("paper-profile",{firstName:"Juan",lastName:"Dela Cruz",phone:""})
  const [address,setAddress]=stored<{label:string;recipient:string;phone:string;street:string;apartment:string;city:string;province:string;postal:string}>("paper-address",{label:"Home",recipient:"",phone:"",street:"",apartment:"",city:"",province:"",postal:""})
  const [messages,setMessages]=stored<{id:string;subject:string;body:string;date:string}[]>("paper-messages",[])
  const [notice,setNotice]=useState("")

  const tabs=["All", "To Pay", "To Ship", "To Receive", "Completed", "Return/Refund", "Cancelled", "Messages & support", "Addresses", "Profile"]

  const submitReturn=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    const orderId = String(f.get("orderId"))
    
    // Create return request
    setReturnRequests(r=>[{
      id:`RET-${Date.now().toString().slice(-6)}`,
      orderId,
      reason:String(f.get("reason")),
      description:String(f.get("description")),
      status:"Requested",
      createdAt:new Date().toISOString(),
    },...r])
    
    // Update order status
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: "Return/Refund" } : o))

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

  const initials=`${profile.firstName[0]||"J"}${profile.lastName[0]||"D"}`.toUpperCase()

  const filteredOrders = tab === "All" ? orders : (["To Pay", "To Ship", "To Receive", "Completed", "Return/Refund", "Cancelled"].includes(tab) ? orders.filter(o => o.status === tab) : orders)

  return <section className="section page">
    <Heading kicker="Customer account" title={`Good to see you, ${profile.firstName || "there"}.`}/>
    <div className="account">
      <aside>
        <i>{initials}</i>
        <strong>{profile.firstName} {profile.lastName}</strong>
        <small>Local demo account</small>
        {tabs.map(t=><button className={tab===t?"active":""} key={t} onClick={()=>{setTab(t);setNotice("")}}>{t}</button>)}
        <button onClick={()=>go("wishlist")}>Wishlist</button>
        <button onClick={()=>go("shop")}>Continue shopping</button>
      </aside>

      <div className="accountContent">
        {notice&&<p className="success">✓ {notice}</p>}

        {["All", "To Pay", "To Ship", "To Receive", "Completed", "Return/Refund", "Cancelled"].includes(tab)&&<>
          <Heading kicker={`${tab} Orders`} title={tab === "All" ? "Order history" : `${tab} Orders`}/>
          {filteredOrders.length
            ? filteredOrders.map(o=><article key={o.id}>
                <span>ORDER<strong>{o.id}</strong></span>
                <span>DATE<strong>{new Date(o.createdAt).toLocaleDateString("en-PH",{day:"2-digit",month:"short",year:"numeric"})}</strong></span>
                <span>STATUS<strong>{o.status}</strong></span>
                <span>TOTAL<strong>{peso(o.total)}</strong></span>
                <button onClick={()=>viewOrder(o.id)}>Details →</button>
              </article>)
            : <p>No {tab.toLowerCase()} orders found.</p>}
        </>}

        {tab==="Returns & refunds"&&<>
          <h2>Returns & refunds</h2>
          <p>Submit a request for an order and track the status here. This demo does not issue real refunds.</p>
          {orders.length===0
            ? <p>You need at least one order before requesting a return.</p>
            : <form className="profile-form" onSubmit={submitReturn}>
                <label>Order
                  <select name="orderId" required defaultValue="">
                    <option value="" disabled>Select an order</option>
                    {orders.filter(o => o.status !== "Return/Refund").map(o=><option key={o.id} value={o.id}>{o.id} · {peso(o.total)} · {o.status}</option>)}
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
          <form className="profile-form" onSubmit={e=>{
            e.preventDefault()
            const f=new FormData(e.currentTarget)
            setAddress({
              label:String(f.get("label")),
              recipient:String(f.get("recipient")),
              phone:String(f.get("phone")),
              street:String(f.get("street")),
              apartment:String(f.get("apartment")),
              city:String(f.get("city")),
              province:String(f.get("province")),
              postal:String(f.get("postal")),
            })
            setNotice("Delivery address saved in this browser.")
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
          <form className="profile-form" onSubmit={e=>{
            e.preventDefault()
            const f=new FormData(e.currentTarget)
            setProfile({
              firstName:String(f.get("firstName")),
              lastName:String(f.get("lastName")),
              phone:String(f.get("phone")),
            })
            setNotice("Profile changes saved in this browser.")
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

function OrderDetail({order,go}:{order?:Order|null, go:(p:Page)=>void}){
  if(!order) return <section className="section page"><Empty text="Order not found." action={()=>go("account")}/></section>

  return <section className="section page">
    <button className="secondary" onClick={()=>go("account")} style={{marginBottom:"2rem"}}>← Back to Orders</button>
    <div className="heading">
      <div>
        <p className="eyebrow">Order {order.id}</p>
        <h2>Order details</h2>
        <p style={{color:"var(--muted)",marginTop:".5rem"}}>Placed on {new Date(order.createdAt).toLocaleDateString("en-PH", {dateStyle:"long"})}</p>
      </div>
      <div style={{textAlign:"right"}}>
        <span style={{display:"inline-block", padding:".5rem 1rem", background:"var(--sage)", borderRadius:"2rem", fontSize:".8rem", fontWeight:700}}>{order.status}</span>
      </div>
    </div>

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
        <p style={{fontSize:".8rem", color:"var(--muted)"}}>{order.paymentMethod}</p>
      </aside>
    </div>
  </section>
}

/* ---------- support ---------- */

function Support(){
  const [sent,setSent]=useState(false),[requests,setRequests]=stored<{id:string;subject:string}[]>("paper-support",[])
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

function Reviews({product}:{product:Product}){
  const key=`paper-reviews-${product.id}`
  const [reviews,setReviews]=stored<{id:string;name:string;rating:number;body:string;date:string}[]>(key,[])
  const [rating,setRating]=useState(5),[submitted,setSubmitted]=useState(false)

  const submit=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    setReviews(r=>[{
      id:`REV-${Date.now()}`,
      name:String(f.get("name")),
      rating,
      body:String(f.get("body")),
      date:new Date().toLocaleDateString("en-PH"),
    },...r])
    e.currentTarget.reset()
    setRating(5)
    setSubmitted(true)
  }

  const deleteReview = (id: string) => {
    if(confirm("Are you sure you want to delete this review?")) {
      setReviews(r => r.filter(rev => rev.id !== id))
    }
  }

  const averageRating = useMemo(() => {
    if(reviews.length === 0) return product.rating
    const sum = reviews.reduce((acc, rev) => acc + rev.rating, 0)
    return Number(((sum + (product.rating * product.reviews)) / (reviews.length + product.reviews)).toFixed(1))
  }, [reviews, product])

  return <section className="reviews">
    <h2>Customer notes</h2>
    <p className="review-summary">★ {averageRating} / 5 <span>Based on {product.reviews+reviews.length} ratings</span></p>
    <form onSubmit={submit}>
      <h3>Leave a review</h3>
      <label>Your name<input name="name" required maxLength={60} placeholder="Name"/></label>
      <label>Your rating
        <select value={rating} onChange={e=>setRating(Number(e.target.value))}>
          {[5,4,3,2,1].map(n=><option key={n} value={n}>{"★".repeat(n)} ({n}/5)</option>)}
        </select>
      </label>
      <label>Your review<textarea name="body" required minLength={8} maxLength={500} placeholder="What did you think of this product?"/></label>
      <button className="secondary" type="submit">Submit review</button>
      {submitted&&<small className="success">Your review has been saved on this device.</small>}
    </form>
    <div className="review-list">
      {reviews.length
        ? reviews.map(r=><article key={r.id}>
            <div>
              <strong>{r.name}</strong>
              <span>{"★".repeat(r.rating)}{"☆".repeat(5-r.rating)}</span>
            </div>
            <small>{r.date} <button onClick={()=>deleteReview(r.id)} style={{background:"none", border:"none", color:"var(--terra)", cursor:"pointer", marginLeft:"1rem", textDecoration:"underline"}}>Delete</button></small>
            <p>{r.body}</p>
          </article>)
        : <p>No customer-written reviews yet. Be the first to share a note.</p>}
    </div>
    <small className="disclaimer">Reviews are saved locally in this browser and are not verified purchases.</small>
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
    ["Are payments processed?","No. This is a frontend prototype; payment options are illustrative and no payment details are sent or charged."],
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

function MiniCart({items,cart,setCart,subtotal,close,go}:{items:Product[];cart:Cart;setCart:React.Dispatch<React.SetStateAction<Cart>>;subtotal:number;close:()=>void;go:(p:Page)=>void}){
  const delivery=subtotal>=1500?0:120
  
  const updateQty = (id: string, q: number) => {
    const product = products.find(p => p.id === id)
    if(!product) return
    if(q > product.stock) {
      alert(`Only ${product.stock} available.`)
      return
    }
    setCart(c=>({...c,[id]:q}))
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
                <button className="remove-mini" onClick={()=>setCart(c=>{const n={...c};delete n[p.id];return n})}>Remove</button>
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
      </section>
    </div>
    <small>© 2025 Sari School Supplies · A Sari-Smart department　 Prototype storefront · Local demo data</small>
  </footer>
}
